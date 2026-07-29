// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IInterestRateModel} from "./interfaces/IInterestRateModel.sol";
import {InterestMath} from "./libraries/InterestMath.sol";

/// @title InterestRateModel
/// @notice Kinked (double-slope) interest rate model for the Vaultra lending protocol.
/// @dev Implements a piecewise-linear borrow rate curve similar to Compound v2 / Aave v2.
///      Parameters are immutable after construction.
///
///      Rate curve:
///        - 0% → optimalUtilization: rate = baseRate + (optimalRate - baseRate) × util / optimal
///        - optimalUtilization → 100%: rate = optimalRate + (maxRate - optimalRate) × (util - optimal) / (1 - optimal)
///
/// @dev Design decisions:
///
/// **Immutable parameters:** Rates and the kink point are set at deployment and cannot change.
/// This eliminates governance risk and makes the model auditable at a glance.
///
/// **No supply-side yield (v1):** getSupplyRate() returns 0. Supply-side yield requires a
/// reserve factor and is reserved for future implementation.
///
/// **Rate as WAD per second:** All rates are in WAD (1e18 = 100%) per second.
contract InterestRateModel is IInterestRateModel {
    // ─── Ownable (inline) ───

    address private _owner;

    modifier onlyOwner() {
        if (msg.sender != _owner) revert OwnableUnauthorizedAccount(msg.sender);
        _;
    }

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error OwnableUnauthorizedAccount(address account);

    // ─── Immutable Parameters ───

    /// @inheritdoc IInterestRateModel
    uint256 public immutable override baseRate;

    /// @inheritdoc IInterestRateModel
    uint256 public immutable override optimalRate;

    /// @inheritdoc IInterestRateModel
    uint256 public immutable override maxRate;

    /// @inheritdoc IInterestRateModel
    uint256 public immutable override optimalUtilization;

    // ─── Errors ───

    error InvalidParameters();
    error ZeroOptimalUtilization();

    // ─── Events ───

    event InterestRateModelDeployed(
        uint256 baseRate,
        uint256 optimalRate,
        uint256 maxRate,
        uint256 optimalUtilization
    );

    // ─── Constructor ───

    /// @param _baseRate The base (idle) interest rate at 0% utilization (WAD per second).
    /// @param _optimalRate The interest rate at the kink point (WAD per second).
    /// @param _maxRate The maximum interest rate at 100% utilization (WAD per second).
    /// @param _optimalUtilization The kink point (WAD, e.g., 0.8e18 = 80%).
    constructor(
        uint256 _baseRate,
        uint256 _optimalRate,
        uint256 _maxRate,
        uint256 _optimalUtilization
    ) {
        if (_optimalUtilization == 0 || _optimalUtilization > 1e18) revert InvalidParameters();
        if (_baseRate > _optimalRate || _optimalRate > _maxRate) revert InvalidParameters();

        baseRate = _baseRate;
        optimalRate = _optimalRate;
        maxRate = _maxRate;
        optimalUtilization = _optimalUtilization;

        _owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
        emit InterestRateModelDeployed(
            _baseRate,
            _optimalRate,
            _maxRate,
            _optimalUtilization
        );
    }

    // ─── Admin ───

    function owner() external view returns (address) {
        return _owner;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert OwnableUnauthorizedAccount(newOwner);
        address oldOwner = _owner;
        _owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }

    // ─── IInterestRateModel Implementation ───

    /// @inheritdoc IInterestRateModel
    function getBorrowRate(uint256 utilization) external view override returns (uint256) {
        return InterestMath.calculateBorrowRateKinked(
            utilization,
            baseRate,
            optimalRate,
            maxRate,
            optimalUtilization
        );
    }

    /// @inheritdoc IInterestRateModel
    function getSupplyRate(uint256 /*utilization*/) external pure override returns (uint256) {
        return 0;
    }

    /// @inheritdoc IInterestRateModel
    function getUtilization(uint256 totalSupplied, uint256 totalBorrowed)
        external
        pure
        override
        returns (uint256)
    {
        return InterestMath.calculateUtilization(totalSupplied, totalBorrowed);
    }
}
