// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title InterestMath
/// @notice Library for interest rate and utilization calculations.
/// @dev All values use WAD (1e18 = 1.0) fixed-point arithmetic.
///      Rates are expressed as WAD per second (e.g., 1e18 = 100% per second).
///
/// Interest accrual uses simple linear approximation:
///   accruedInterest = principal * ratePerSecond * elapsedSeconds
///
/// This is the standard pattern used by Aave v2/v3 and Compound v2.
/// No compounding within a single accrual period.
library InterestMath {
    uint256 private constant WAD = 1e18;

    /// @notice Calculate linear interest accrued over a time period.
    /// @param principal The outstanding principal amount.
    /// @param ratePerSecond The annualized rate per second (WAD).
    /// @param elapsedSeconds The time elapsed since the last accrual.
    /// @return accrued The interest accrued (principal * rate * time).
    /// @dev Uses full precision multiplication: (principal * rate * time) / WAD.
    ///      Reverts on overflow for extremely large values.
    function calculateLinearInterest(
        uint256 principal,
        uint256 ratePerSecond,
        uint256 elapsedSeconds
    ) internal pure returns (uint256 accrued) {
        if (principal == 0 || ratePerSecond == 0 || elapsedSeconds == 0) {
            return 0;
        }
        accrued = (principal * ratePerSecond * elapsedSeconds) / WAD;
    }

    /// @notice Calculate utilization ratio.
    /// @param totalSupplied Total assets supplied to the market.
    /// @param totalBorrowed Total assets borrowed from the market.
    /// @return utilization The utilization ratio in WAD (1e18 = 100%).
    /// @dev Returns 0 if totalSupplied is 0.
    ///      Utilization = totalBorrowed / totalSupplied.
    ///      Caller must ensure totalBorrowed <= totalSupplied (protocol invariant).
    function calculateUtilization(uint256 totalSupplied, uint256 totalBorrowed)
        internal
        pure
        returns (uint256 utilization)
    {
        if (totalSupplied == 0) {
            return 0;
        }
        return (totalBorrowed * WAD) / totalSupplied;
    }

    /// @notice Calculate the kinked borrow rate based on utilization.
    /// @dev Piecewise linear function:
    ///      - utilization <= optimal: rate = baseRate + (optimalRate - baseRate) * utilization / optimal
    ///      - utilization > optimal:  rate = optimalRate + (maxRate - optimalRate) * (utilization - optimal) / (WAD - optimal)
    /// @param utilization Current utilization (WAD).
    /// @param baseRate Idle rate at 0% utilization (WAD per second).
    /// @param optimalRate Rate at the kink point (WAD per second).
    /// @param maxRate Rate at 100% utilization (WAD per second).
    /// @param optimalUtilization The kink point (WAD, e.g., 0.8e18 = 80%).
    /// @return rate The calculated borrow rate (WAD per second).
    function calculateBorrowRateKinked(
        uint256 utilization,
        uint256 baseRate,
        uint256 optimalRate,
        uint256 maxRate,
        uint256 optimalUtilization
    ) internal pure returns (uint256 rate) {
        if (utilization <= optimalUtilization) {
            // Slope 1: baseRate -> optimalRate
            // rate = baseRate + (optimalRate - baseRate) * utilization / optimalUtilization
            uint256 slope = optimalRate - baseRate;
            rate = baseRate + (slope * utilization) / optimalUtilization;
        } else {
            // Slope 2: optimalRate -> maxRate (steeper)
            // rate = optimalRate + (maxRate - optimalRate) * (utilization - optimal) / (WAD - optimal)
            uint256 excessUtilization = utilization - optimalUtilization;
            uint256 remainingUtilization = WAD - optimalUtilization;
            uint256 slope = maxRate - optimalRate;
            rate = optimalRate + (slope * excessUtilization) / remainingUtilization;
        }
    }

    /// @notice Update the borrow index with accrued interest.
    /// @param currentIndex The current borrow index (starts at WAD).
    /// @param ratePerSecond The interest rate per second (WAD).
    /// @param elapsedSeconds Time since the last index update.
    /// @return newIndex The updated borrow index.
    /// @dev The borrow index tracks cumulative interest. Each borrower's debt is
    ///      multiplied by (newIndex / indexAtBorrow) to get the current debt.
    function updateBorrowIndex(
        uint256 currentIndex,
        uint256 ratePerSecond,
        uint256 elapsedSeconds
    ) internal pure returns (uint256 newIndex) {
        if (ratePerSecond == 0 || elapsedSeconds == 0) {
            return currentIndex;
        }
        uint256 interestFactor = (ratePerSecond * elapsedSeconds) / WAD;
        newIndex = currentIndex + (currentIndex * interestFactor) / WAD;
    }

    /// @notice Calculate a borrower's current debt from their principal and index values.
    /// @param borrowedAmount The principal amount borrowed.
    /// @param borrowIndexAtDeposit The borrow index when the debt was last updated.
    /// @param currentBorrowIndex The current market borrow index.
    /// @return currentDebt The borrower's current debt including accrued interest.
    /// @dev currentDebt = borrowedAmount * currentBorrowIndex / borrowIndexAtDeposit
    function calculateCurrentDebt(
        uint256 borrowedAmount,
        uint256 borrowIndexAtDeposit,
        uint256 currentBorrowIndex
    ) internal pure returns (uint256 currentDebt) {
        if (borrowedAmount == 0) {
            return 0;
        }
        if (borrowIndexAtDeposit == 0) {
            return borrowedAmount;
        }
        currentDebt = (borrowedAmount * currentBorrowIndex) / borrowIndexAtDeposit;
    }
}
