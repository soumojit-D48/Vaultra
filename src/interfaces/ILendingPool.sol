// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ILendingPool
/// @notice Interface for the Vaultra lending pool contract.
/// @dev Defines all external functions, events, errors, and data structures for the
///      lending pool. This interface contains no implementation logic — only the ABI
///      surface that downstream consumers (frontend, tests, scripts) depend on.
///
/// @dev Design decisions documented here:
///
/// **Interest compounding (PRD §10 #1):**
/// Interest is accrued linearly at each state-changing interaction (deposit, borrow,
/// repay, withdraw, liquidate) for the touched market. This is the standard pattern
/// used by Aave v2/v3 and Compound v2 — simple to reason about, gas-efficient, and
/// sufficient for a learning project. The accrual function uses `block.timestamp` as
/// the time source. No continuous compounding or per-block accrual is implemented.
///
/// **Close factor (PRD §10 #3):**
/// The close factor is set to 50% (5e17 in WAD). This means a liquidator can repay
/// up to 50% of a position's outstanding debt in a single liquidation call. This
/// prevents instant full liquidation in one adversarial transaction while still
/// allowing meaningful debt reduction. The value is stored in the contract as a
/// constant and is not configurable by the admin in v1.
///
/// **Oracle staleness threshold (PRD §10 #2):**
/// Oracle data is considered stale if `block.timestamp - updatedAt > 3600` (1 hour).
/// Interactions that depend on price data revert if the feed is stale. This threshold
/// is chosen to balance freshness with Sepolia's variable block times. The threshold
/// is configurable by the admin in case it needs to be adjusted for different feeds.
///
/// **Liquidation bonus:**
/// The liquidation bonus (e.g., 5%) is applied as a discount on collateral price for
/// the liquidator. If collateral is worth $100 and the bonus is 5%, the liquidator
/// receives $105 worth of collateral for every $100 of debt repaid.
interface ILendingPool {
    // ───────────────────────── Structs ─────────────────────────

    /// @notice Configuration and state for a single lending market.
    /// @param asset The ERC20 token address for this market.
    /// @param priceFeed Chainlink AggregatorV3 price feed address for this asset.
    /// @param collateralFactor Max LTV ratio (WAD). E.g., 0.8e18 = 80% LTV.
    /// @param liquidationThreshold HF threshold below which liquidation is allowed (WAD).
    /// @param liquidationBonus Bonus given to liquidator as a fraction of repaid debt (WAD).
    /// @param isActive Whether the market accepts new deposits/borrows.
    /// @param totalSupplied Total assets deposited by all users (in asset's smallest unit).
    /// @param totalBorrowed Total assets borrowed by all users (in asset's smallest unit).
    /// @param lastAccrualTimestamp Timestamp of the last interest accrual for this market.
    /// @param borrowIndex Cumulative interest index for borrowers. Starts at 1e18 and grows.
    struct Market {
        address asset;
        address priceFeed;
        uint256 collateralFactor;
        uint256 liquidationThreshold;
        uint256 liquidationBonus;
        bool isActive;
        uint256 totalSupplied;
        uint256 totalBorrowed;
        uint256 lastAccrualTimestamp;
        uint256 borrowIndex;
    }

    /// @notice A user's per-market deposit and debt balances.
    /// @param deposited Amount of the asset deposited as collateral.
    /// @param borrowedAmount Amount of the asset borrowed (principal, before interest).
    /// @param borrowIndexAtDeposit The borrowIndex snapshot when this debt was last updated.
    struct Position {
        uint256 deposited;
        uint256 borrowedAmount;
        uint256 borrowIndexAtDeposit;
    }

    // ───────────────────────── Events ─────────────────────────

    /// @notice Emitted when a user deposits collateral into a market.
    event Deposited(address indexed user, address indexed asset, uint256 amount);

    /// @notice Emitted when a user borrows from a market.
    event Borrowed(address indexed user, address indexed asset, uint256 amount);

    /// @notice Emitted when a user repays debt to a market.
    event Repaid(address indexed user, address indexed asset, uint256 amount);

    /// @notice Emitted when a user withdraws collateral from a market.
    event Withdrawn(address indexed user, address indexed asset, uint256 amount);

    /// @notice Emitted when a position is liquidated.
    /// @param liquidator The address that performed the liquidation.
    /// @param user The address of the liquidated position owner.
    /// @param debtRepaid Amount of debt repaid by the liquidator.
    /// @param collateralSeized Amount of collateral transferred to the liquidator.
    event Liquidated(
        address indexed liquidator,
        address indexed user,
        address indexed debtAsset,
        uint256 debtRepaid,
        address collateralAsset,
        uint256 collateralSeized
    );

    /// @notice Emitted when a new market is added by the admin.
    event MarketAdded(address indexed asset, address priceFeed, uint256 collateralFactor);

    /// @notice Emitted when the protocol is paused.
    event Paused();

    /// @notice Emitted when the protocol is unpaused.
    event Unpaused();

    // ───────────────────────── Errors ─────────────────────────

    /// @notice Thrown when a zero amount is provided to deposit/borrow/repay/withdraw.
    error ZeroAmount();

    /// @notice Thrown when the market does not exist.
    error MarketNotFound();

    /// @notice Thrown when the market is not active (paused or not yet added).
    error MarketNotActive();

    /// @notice Thrown when a borrow or withdrawal would put the user's health factor below 1.
    error HealthFactorBelowOne();

    /// @notice Thrown when a user has insufficient deposited balance for a withdrawal.
    error InsufficientDeposit();

    /// @notice Thrown when a user has insufficient debt for a repayment.
    error InsufficientDebt();

    /// @notice Thrown when the liquidation is not allowed (health factor >= 1).
    error PositionNotLiquidatable();

    /// @notice Thrown when the liquidation would exceed the close factor limit.
    error ExceedsCloseFactor();

    /// @notice Thrown when the caller is not the owner/admin.
    error NotOwner();

    /// @notice Thrown when the protocol is paused and the action is not allowed.
    error ProtocolPaused();

    /// @notice Thrown when the protocol is not paused but the action requires it to be.
    error ProtocolNotPaused();

    /// @notice Thrown when an ERC20 transfer fails.
    error TransferFailed();

    /// @notice Thrown when the oracle returns an invalid or stale price.
    error InvalidOraclePrice();

    /// @notice Thrown when a market already exists.
    error MarketAlreadyExists();

    // ───────────────────────── Functions ─────────────────────────

    /// @notice Deposit an ERC20 asset as collateral into the lending pool.
    /// @param asset The ERC20 token address to deposit.
    /// @param amount The amount to deposit (must be > 0).
    /// @dev Transfers `amount` of `asset` from `msg.sender` to this contract.
    ///      Updates the user's position and market totals. No supply-side yield in v1.
    function deposit(address asset, uint256 amount) external;

    /// @notice Borrow an ERC20 asset against deposited collateral.
    /// @param asset The ERC20 token address to borrow.
    /// @param amount The amount to borrow (must be > 0).
    /// @dev Accrues interest on the user's existing debt for this market.
    ///      Transfers `amount` of `asset` from this contract to `msg.sender`.
    ///      Reverts if the resulting health factor would be below 1.
    function borrow(address asset, uint256 amount) external;

    /// @notice Repay outstanding debt for a given market.
    /// @param asset The ERC20 token address of the debt to repay.
    /// @param amount The amount to repay (must be > 0). Capped to actual debt if overpaid.
    /// @dev Accrues interest first, then reduces the user's debt.
    ///      Transfers `amount` of `asset` from `msg.sender` to this contract.
    function repay(address asset, uint256 amount) external;

    /// @notice Withdraw deposited collateral, subject to health factor constraints.
    /// @param asset The ERC20 token address to withdraw.
    /// @param amount The amount to withdraw (must be > 0).
    /// @dev Reverts if withdrawal would put health factor below 1.
    ///      Transfers `amount` of `asset` from this contract to `msg.sender`.
    function withdraw(address asset, uint256 amount) external;

    /// @notice Liquidate an undercollateralized position.
    /// @param user The address of the position to liquidate.
    /// @param debtAsset The ERC20 token address of the debt to repay.
    /// @param collateralAsset The ERC20 token address of the collateral to seize.
    /// @param debtAmount The amount of debt to repay (must be > 0, capped by close factor).
    /// @dev Only callable when the target position's health factor is below 1.
    ///      The liquidator receives collateral worth `debtAmount + bonus` at oracle prices.
    ///      Reverts if the debt repayment exceeds the close factor (50%).
    function liquidate(
        address user,
        address debtAsset,
        address collateralAsset,
        uint256 debtAmount
    ) external;

    // ───────────────────────── View Functions ─────────────────────────

    /// @notice Get the current market configuration and state.
    /// @param asset The ERC20 token address of the market.
    /// @return The Market struct for the given asset.
    function getMarket(address asset) external view returns (Market memory);

    /// @notice Get a user's position in a specific market.
    /// @param user The user address.
    /// @param asset The ERC20 token address of the market.
    /// @return The Position struct for the given user and market.
    function getPosition(address user, address asset) external view returns (Position memory);

    /// @notice Calculate a user's current health factor across all markets.
    /// @param user The user address.
    /// @return healthFactor The health factor in WAD (1e18 = healthy threshold).
    /// @return collateralValueUsd Total collateral value in USD (WAD).
    /// @return borrowValueUsd Total borrow value in USD (WAD).
    function getHealthFactor(address user)
        external
        view
        returns (uint256 healthFactor, uint256 collateralValueUsd, uint256 borrowValueUsd);

    /// @notice Get the current borrow rate for a market based on utilization.
    /// @param asset The ERC20 token address of the market.
    /// @return The borrow rate as a WAD per second.
    function getBorrowRate(address asset) external view returns (uint256);

    /// @notice Get the current supply rate for a market.
    /// @param asset The ERC20 token address of the market.
    /// @return The supply rate as a WAD per second.
    /// @dev In v1, supply-side yield is out of scope (returns 0).
    function getSupplyRate(address asset) external view returns (uint256);

    /// @notice Check if the protocol is paused.
    /// @return True if paused, false otherwise.
    function paused() external view returns (bool);

    /// @notice Get the owner/admin address.
    /// @return The owner address.
    function owner() external view returns (address);

    /// @notice Get the close factor (maximum fraction of debt liquidatable per call).
    /// @return The close factor in WAD (5e17 = 50%).
    function closeFactor() external view returns (uint256);

    /// @notice Get the maximum number of markets supported.
    /// @return The max markets count.
    function maxMarkets() external view returns (uint256);

    /// @notice Get the list of all supported market asset addresses.
    /// @return An array of ERC20 token addresses.
    function getSupportedAssets() external view returns (address[] memory);
}
