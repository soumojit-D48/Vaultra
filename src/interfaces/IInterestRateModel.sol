// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IInterestRateModel
/// @notice Interface for the Vaultra interest rate model contract.
/// @dev Defines a kinked (double-slope) interest rate model similar to Compound v2
///      and Aave v2. The borrow rate is a piecewise-linear function of utilization:
///
///      - Below the optimal utilization (kink): rate increases linearly from baseRate
///        to optimalRate.
///      - Above the optimal utilization: rate increases linearly from optimalRate
///        to maxRate (steeper slope).
///
///      This incentivizes borrowing up to the optimal utilization and discourages
///      excessive borrowing beyond it by making debt more expensive.
///
/// @dev Design decisions:
///
/// **Interest compounding:** Linear approximation. Interest accrues on each interaction
/// (not continuously). The accrual formula is: `principal × rate × elapsedSeconds`.
/// This is the standard pattern for learning projects and is sufficient for v1.
///
/// **Rate as WAD per second:** All rates are expressed in WAD (1e18 = 100%) per second.
/// This avoids floating-point issues and makes time-based calculations straightforward.
///
/// **Parameter storage:** The model parameters (baseRate, optimalRate, maxRate,
/// optimalUtilization) are stored in the implementing contract, not the interface.
/// The interface only exposes the rate calculation functions.
interface IInterestRateModel {
    /// @notice Calculate the borrow rate for a given utilization ratio.
    /// @param utilization The current utilization ratio in WAD (1e18 = 100%).
    /// @return The borrow rate as a WAD per second.
    /// @dev Utilization = totalBorrowed / (totalSupplied - totalReserves).
    ///      The rate follows the kinked curve described in the contract notice.
    function getBorrowRate(uint256 utilization) external view returns (uint256);

    /// @notice Calculate the supply rate for a given utilization ratio.
    /// @param utilization The current utilization ratio in WAD (1e18 = 100%).
    /// @return The supply rate as a WAD per second.
    /// @dev In v1, supply-side yield is out of scope (returns 0).
    ///      The supply rate is typically: borrowRate × utilization × (1 - reserveFactor).
    ///      This is reserved for future implementation when supply-side yield is added.
    function getSupplyRate(uint256 utilization) external view returns (uint256);

    /// @notice Get the current utilization ratio for a market.
    /// @param totalSupplied Total assets supplied to the market.
    /// @param totalBorrowed Total assets borrowed from the market.
    /// @return The utilization ratio in WAD (1e18 = 100%).
    /// @dev Returns 0 if totalSupplied is 0 (no deposits yet).
    ///      Utilization = totalBorrowed / totalSupplied.
    function getUtilization(uint256 totalSupplied, uint256 totalBorrowed)
        external
        pure
        returns (uint256);

    /// @notice Get the base (idle) interest rate at zero utilization.
    /// @return The base rate in WAD per second.
    function baseRate() external view returns (uint256);

    /// @notice Get the interest rate at optimal utilization (the kink point).
    /// @return The optimal rate in WAD per second.
    function optimalRate() external view returns (uint256);

    /// @notice Get the maximum interest rate at 100% utilization.
    /// @return The max rate in WAD per second.
    function maxRate() external view returns (uint256);

    /// @notice Get the optimal utilization threshold (the kink point).
    /// @return The optimal utilization in WAD (e.g., 0.8e18 = 80%).
    function optimalUtilization() external view returns (uint256);
}
