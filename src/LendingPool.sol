// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";

import {ILendingPool} from "./interfaces/ILendingPool.sol";
import {IInterestRateModel} from "./interfaces/IInterestRateModel.sol";
import {IPriceOracle} from "./interfaces/IPriceOracle.sol";
import {HealthFactorLib} from "./libraries/HealthFactorLib.sol";
import {InterestMath} from "./libraries/InterestMath.sol";

interface IERC20Metadata {
    function decimals() external view returns (uint8);
}

/// @title LendingPool
/// @notice Core lending pool for the Vaultra protocol — manages deposits, borrows, and interest accrual.
/// @dev Implements ILendingPool. Uses OpenZeppelin for access control, reentrancy protection, and pausability.
///
///      Phase 5 scope: deposit, borrow, interest accrual, admin market management, pause behavior.
///      Phase 6 scope: repay, withdraw.
///      Phase 7 will add: liquidation.
///
/// @dev Key invariants:
///      - totalSupplied >= totalBorrowed (protocol solvency)
///      - borrowIndex starts at 1e18 and only grows (monotonic)
///      - Interest accrues linearly at each state-changing interaction
contract LendingPool is ILendingPool, ReentrancyGuard, Ownable2Step, Pausable {
    using SafeERC20 for IERC20;

    // ─── Constants ───

    uint256 public constant override closeFactor = 5e17; // 50%
    uint256 public constant override maxMarkets = 10;
    uint256 private constant WAD = 1e18;
    uint256 private constant INITIAL_BORROW_INDEX = 1e18;

    // ─── Storage ───

    IInterestRateModel public immutable interestRateModel;
    IPriceOracle public immutable priceOracle;

    /// @dev asset address => Market struct.
    mapping(address => Market) private _markets;

    /// @dev asset address => decimals (cached from ERC20 at market creation).
    mapping(address => uint8) private _assetDecimals;

    /// @dev user => asset => Position struct.
    mapping(address => mapping(address => Position)) private _positions;

    /// @dev Ordered list of supported assets for enumeration.
    address[] private _supportedAssets;

    // ─── Constructor ───

    /// @param initialOwner The protocol admin address.
    /// @param _interestRateModel The deployed InterestRateModel contract.
    /// @param _priceOracle The deployed PriceOracle contract.
    constructor(
        address initialOwner,
        IInterestRateModel _interestRateModel,
        IPriceOracle _priceOracle
    ) Ownable(initialOwner) {
        interestRateModel = _interestRateModel;
        priceOracle = _priceOracle;
    }

    // ─── Overrides (resolve conflicts between ILendingPool and OZ) ───

    /// @inheritdoc ILendingPool
    function owner() public view override(ILendingPool, Ownable) returns (address) {
        return super.owner();
    }

    /// @inheritdoc ILendingPool
    function paused() public view override(ILendingPool, Pausable) returns (bool) {
        return super.paused();
    }

    // ─── Admin Functions ───

    /// @notice Add a new lending market.
    /// @param asset The ERC20 token address.
    /// @param priceFeed The Chainlink price feed address for this asset.
    /// @param collateralFactor Max LTV ratio (WAD).
    /// @param _liquidationThreshold HF threshold below which liquidation is allowed (WAD).
    /// @param _liquidationBonus Bonus given to liquidator (WAD).
    function addMarket(
        address asset,
        address priceFeed,
        uint256 collateralFactor,
        uint256 _liquidationThreshold,
        uint256 _liquidationBonus
    ) external onlyOwner {
        if (_markets[asset].asset != address(0)) revert MarketAlreadyExists();
        if (_supportedAssets.length >= maxMarkets) revert MarketAlreadyExists();

        uint8 decimals = IERC20Metadata(asset).decimals();

        _markets[asset] = Market({
            asset: asset,
            priceFeed: priceFeed,
            collateralFactor: collateralFactor,
            liquidationThreshold: _liquidationThreshold,
            liquidationBonus: _liquidationBonus,
            isActive: true,
            totalSupplied: 0,
            totalBorrowed: 0,
            lastAccrualTimestamp: block.timestamp,
            borrowIndex: INITIAL_BORROW_INDEX
        });

        _assetDecimals[asset] = decimals;
        _supportedAssets.push(asset);

        emit MarketAdded(asset, priceFeed, collateralFactor);
    }

    /// @notice Pause all protocol interactions (deposits, borrows).
    function pause() external onlyOwner {
        _pause();
    }

    /// @notice Unpause the protocol.
    function unpause() external onlyOwner {
        _unpause();
    }

    // ─── Core Functions (Phase 5+6: deposit, borrow, repay, withdraw) ───

    /// @inheritdoc ILendingPool
    function deposit(address asset, uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        if (!_markets[asset].isActive) revert MarketNotActive();

        _accrueInterest(asset);

        IERC20(asset).safeTransferFrom(msg.sender, address(this), amount);

        _markets[asset].totalSupplied += amount;
        _positions[msg.sender][asset].deposited += amount;

        emit Deposited(msg.sender, asset, amount);
    }

    /// @inheritdoc ILendingPool
    function borrow(address asset, uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        if (!_markets[asset].isActive) revert MarketNotActive();

        _accrueInterest(asset);

        // Update user's existing debt position with accrued interest
        Position storage pos = _positions[msg.sender][asset];
        if (pos.borrowedAmount > 0) {
            pos.borrowedAmount = InterestMath.calculateCurrentDebt(
                pos.borrowedAmount,
                pos.borrowIndexAtDeposit,
                _markets[asset].borrowIndex
            );
        }
        pos.borrowIndexAtDeposit = _markets[asset].borrowIndex;

        // Check health factor after borrow
        pos.borrowedAmount += amount;
        _checkHealthFactor(msg.sender);

        // Transfer tokens to borrower
        _markets[asset].totalBorrowed += amount;
        IERC20(asset).safeTransfer(msg.sender, amount);

        emit Borrowed(msg.sender, asset, amount);
    }

    /// @inheritdoc ILendingPool
    function repay(address asset, uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        if (!_markets[asset].isActive) revert MarketNotActive();

        _accrueInterest(asset);

        Position storage pos = _positions[msg.sender][asset];
        if (pos.borrowedAmount == 0) revert InsufficientDebt();

        // Calculate current debt including accrued interest
        uint256 currentDebt = InterestMath.calculateCurrentDebt(
            pos.borrowedAmount,
            pos.borrowIndexAtDeposit,
            _markets[asset].borrowIndex
        );

        // Cap repayment to actual debt (overpayment handling)
        uint256 repayAmount = amount > currentDebt ? currentDebt : amount;

        // Calculate principal portion to reduce totalBorrowed
        // (totalBorrowed tracks principal only, not interest)
        uint256 principalReduction = (repayAmount * pos.borrowIndexAtDeposit)
            / _markets[asset].borrowIndex;

        // Update position
        if (repayAmount >= currentDebt) {
            // Full repayment — zero out position
            pos.borrowedAmount = 0;
            pos.borrowIndexAtDeposit = 0;
        } else {
            // Partial repayment — reduce principal proportionally
            pos.borrowedAmount = ((currentDebt - repayAmount) * pos.borrowIndexAtDeposit)
                / _markets[asset].borrowIndex;
        }

        // Update market totals (principal only)
        _markets[asset].totalBorrowed -= principalReduction;

        // Transfer tokens from repayer to pool
        IERC20(asset).safeTransferFrom(msg.sender, address(this), repayAmount);

        emit Repaid(msg.sender, asset, repayAmount);
    }

    /// @inheritdoc ILendingPool
    function withdraw(address asset, uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        if (!_markets[asset].isActive) revert MarketNotActive();

        _accrueInterest(asset);

        Position storage pos = _positions[msg.sender][asset];
        if (amount > pos.deposited) revert InsufficientDeposit();

        // Update position and market
        pos.deposited -= amount;
        _markets[asset].totalSupplied -= amount;

        // Check health factor after withdrawal
        _checkHealthFactor(msg.sender);

        // Transfer tokens from pool to withdrawer
        IERC20(asset).safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, asset, amount);
    }

    /// @inheritdoc ILendingPool
    /// @dev Liquidation is intentionally NOT gated by `whenNotPaused` — it is a safety
    ///      mechanism that must remain operational during emergencies.
    function liquidate(
        address user,
        address debtAsset,
        address collateralAsset,
        uint256 debtAmount
    ) external nonReentrant {
        if (debtAmount == 0) revert ZeroAmount();
        if (_markets[debtAsset].asset == address(0)) revert MarketNotFound();
        if (_markets[collateralAsset].asset == address(0)) revert MarketNotFound();
        if (!_markets[debtAsset].isActive) revert MarketNotActive();

        _accrueInterest(debtAsset);

        // --- Validate debt and health ---
        uint256 currentDebt;
        {
            Position storage debtPos = _positions[user][debtAsset];
            if (debtPos.borrowedAmount == 0) revert InsufficientDebt();
            currentDebt = InterestMath.calculateCurrentDebt(
                debtPos.borrowedAmount,
                debtPos.borrowIndexAtDeposit,
                _markets[debtAsset].borrowIndex
            );
        }

        {
            (uint256 healthFactor,,) = _calculateHealthFactor(user);
            if (healthFactor >= WAD) revert PositionNotLiquidatable();
        }

        // --- Close factor enforcement ---
        uint256 repayAmount = debtAmount;
        if (repayAmount > (currentDebt * closeFactor) / WAD) revert ExceedsCloseFactor();

        // --- Calculate collateral to seize ---
        uint256 collateralSeized;
        {
            (uint256 debtPrice,) = priceOracle.getAssetPrice(debtAsset);
            (uint256 collateralPrice,) = priceOracle.getAssetPrice(collateralAsset);
            collateralSeized = _calculateCollateralSeized(
                repayAmount,
                debtPrice,
                _assetDecimals[debtAsset],
                collateralPrice,
                _assetDecimals[collateralAsset],
                _markets[collateralAsset].liquidationBonus
            );
        }

        // Cap to user's deposited collateral
        Position storage collateralPos = _positions[user][collateralAsset];
        if (collateralSeized > collateralPos.deposited) {
            collateralSeized = collateralPos.deposited;
        }

        // --- Update debt position ---
        {
            Position storage debtPos = _positions[user][debtAsset];
            uint256 principalReduction = (repayAmount * debtPos.borrowIndexAtDeposit)
                / _markets[debtAsset].borrowIndex;

            if (repayAmount >= currentDebt) {
                debtPos.borrowedAmount = 0;
                debtPos.borrowIndexAtDeposit = 0;
            } else {
                debtPos.borrowedAmount = ((currentDebt - repayAmount)
                    * debtPos.borrowIndexAtDeposit)
                    / _markets[debtAsset].borrowIndex;
            }

            _markets[debtAsset].totalBorrowed -= principalReduction;
        }

        // --- Update collateral position ---
        collateralPos.deposited -= collateralSeized;
        _markets[collateralAsset].totalSupplied -= collateralSeized;

        // --- Transfers ---
        IERC20(debtAsset).safeTransferFrom(msg.sender, address(this), repayAmount);
        IERC20(collateralAsset).safeTransfer(msg.sender, collateralSeized);

        emit Liquidated(
            msg.sender,
            user,
            debtAsset,
            repayAmount,
            collateralAsset,
            collateralSeized
        );
    }

    // ─── View Functions ───

    /// @inheritdoc ILendingPool
    function getMarket(address asset) external view override returns (Market memory) {
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        return _markets[asset];
    }

    /// @inheritdoc ILendingPool
    function getPosition(address user, address asset) external view override returns (Position memory) {
        return _positions[user][asset];
    }

    /// @inheritdoc ILendingPool
    function getHealthFactor(address user)
        external
        view
        override
        returns (uint256 healthFactor, uint256 collateralValueUsd, uint256 borrowValueUsd)
    {
        return _calculateHealthFactor(user);
    }

    /// @inheritdoc ILendingPool
    function getBorrowRate(address asset) external view override returns (uint256) {
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        Market memory market = _markets[asset];
        if (market.totalSupplied == 0) return 0;
        uint256 utilization = InterestMath.calculateUtilization(
            market.totalSupplied,
            market.totalBorrowed
        );
        return interestRateModel.getBorrowRate(utilization);
    }

    /// @inheritdoc ILendingPool
    function getSupplyRate(address asset) external view override returns (uint256) {
        if (_markets[asset].asset == address(0)) revert MarketNotFound();
        return 0; // v1: no supply-side yield
    }

    /// @inheritdoc ILendingPool
    function getSupportedAssets() external view override returns (address[] memory) {
        return _supportedAssets;
    }

    // ─── Internal Functions ───

    /// @dev Accrue interest for a market since the last accrual.
    function _accrueInterest(address asset) internal {
        Market storage market = _markets[asset];

        if (market.totalBorrowed == 0) {
            market.lastAccrualTimestamp = block.timestamp;
            return;
        }

        uint256 elapsed = block.timestamp - market.lastAccrualTimestamp;
        if (elapsed == 0) return;

        uint256 utilization = InterestMath.calculateUtilization(
            market.totalSupplied,
            market.totalBorrowed
        );
        uint256 borrowRate = interestRateModel.getBorrowRate(utilization);

        market.borrowIndex = InterestMath.updateBorrowIndex(
            market.borrowIndex,
            borrowRate,
            elapsed
        );
        market.lastAccrualTimestamp = block.timestamp;
    }

    /// @dev Calculate the amount of collateral to seize given a debt repayment amount.
    ///      collateralSeized = (debtAmount × debtPrice / collateralPrice) × (1 + bonus),
    ///      with decimal adjustments to convert between token units.
    function _calculateCollateralSeized(
        uint256 debtAmount,
        uint256 debtPrice,
        uint8 debtDecimals,
        uint256 collateralPrice,
        uint8 collateralDecimals,
        uint256 liquidationBonus
    ) internal pure returns (uint256) {
        // Convert debt amount to USD value (WAD) using the oracle price
        uint256 debtValueUsd = HealthFactorLib.calculateCollateralValue(
            debtAmount,
            debtPrice,
            debtDecimals
        );

        // Apply liquidation bonus: collateral value = debt value × (1 + bonus)
        uint256 collateralValueUsd = (debtValueUsd * (WAD + liquidationBonus)) / WAD;

        // Inverse of calculateCollateralValue: convert USD value back to token amount
        if (collateralDecimals >= 10) {
            return (collateralValueUsd * (10 ** (collateralDecimals - 10))) / collateralPrice;
        } else {
            return collateralValueUsd / (collateralPrice * (10 ** (10 - collateralDecimals)));
        }
    }

    /// @dev Check that the user's health factor is >= 1 after a borrow/withdraw.
    function _checkHealthFactor(address user) internal view {
        (uint256 healthFactor,,) = _calculateHealthFactor(user);
        if (healthFactor < WAD) revert HealthFactorBelowOne();
    }

    /// @dev Calculate a user's health factor across all markets.
    function _calculateHealthFactor(address user)
        internal
        view
        returns (uint256 healthFactor, uint256 totalCollateralUsd, uint256 totalBorrowUsd)
    {
        uint256 maxLiquidationThreshold = 0;

        for (uint256 i = 0; i < _supportedAssets.length; i++) {
            address asset = _supportedAssets[i];
            Position memory pos = _positions[user][asset];
            Market memory market = _markets[asset];

            // Collateral value
            if (pos.deposited > 0) {
                (uint256 price,) = priceOracle.getAssetPrice(asset);
                uint256 collateralValue = HealthFactorLib.calculateCollateralValue(
                    pos.deposited,
                    price,
                    _assetDecimals[asset]
                );
                totalCollateralUsd += collateralValue;

                // Use max liquidation threshold for simplicity
                if (market.liquidationThreshold > maxLiquidationThreshold) {
                    maxLiquidationThreshold = market.liquidationThreshold;
                }
            }

            // Borrow value (includes accrued interest)
            if (pos.borrowedAmount > 0) {
                uint256 currentDebt = InterestMath.calculateCurrentDebt(
                    pos.borrowedAmount,
                    pos.borrowIndexAtDeposit,
                    market.borrowIndex
                );

                (uint256 price,) = priceOracle.getAssetPrice(asset);
                uint256 borrowValue = HealthFactorLib.calculateCollateralValue(
                    currentDebt,
                    price,
                    _assetDecimals[asset]
                );
                totalBorrowUsd += borrowValue;
            }
        }

        if (totalBorrowUsd == 0) {
            return (type(uint256).max, totalCollateralUsd, totalBorrowUsd);
        }

        if (totalCollateralUsd == 0) {
            return (0, 0, totalBorrowUsd);
        }

        healthFactor = (totalCollateralUsd * maxLiquidationThreshold) / totalBorrowUsd;
    }
}
