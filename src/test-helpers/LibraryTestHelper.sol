// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {HealthFactorLib} from "../libraries/HealthFactorLib.sol";
import {InterestMath} from "../libraries/InterestMath.sol";

/// @title LibraryTestHelper
/// @notice Exposes internal library functions as external calls for testing.
/// @dev This contract is NOT part of the protocol. It exists solely to make
///      library functions callable from Hardhat tests via viem.
contract LibraryTestHelper {
    // ─── HealthFactorLib wrappers ───

    function calculateHealthFactor(
        uint256 collateralValueUsd,
        uint256 borrowValueUsd,
        uint256 liquidationThreshold
    ) external pure returns (uint256 healthFactor, bool isHealthy) {
        return HealthFactorLib.calculateHealthFactor(
            collateralValueUsd,
            borrowValueUsd,
            liquidationThreshold
        );
    }

    function isLiquidatable(uint256 healthFactor) external pure returns (bool) {
        return HealthFactorLib.isLiquidatable(healthFactor);
    }

    function calculateMaxBorrow(uint256 collateralValueUsd, uint256 collateralFactor)
        external
        pure
        returns (uint256)
    {
        return HealthFactorLib.calculateMaxBorrow(collateralValueUsd, collateralFactor);
    }

    function calculateCollateralValue(uint256 amount, uint256 priceUsd, uint8 decimals)
        external
        pure
        returns (uint256)
    {
        return HealthFactorLib.calculateCollateralValue(amount, priceUsd, decimals);
    }

    // ─── InterestMath wrappers ───

    function calculateLinearInterest(
        uint256 principal,
        uint256 ratePerSecond,
        uint256 elapsedSeconds
    ) external pure returns (uint256) {
        return InterestMath.calculateLinearInterest(principal, ratePerSecond, elapsedSeconds);
    }

    function calculateUtilization(uint256 totalSupplied, uint256 totalBorrowed)
        external
        pure
        returns (uint256)
    {
        return InterestMath.calculateUtilization(totalSupplied, totalBorrowed);
    }

    function calculateBorrowRateKinked(
        uint256 utilization,
        uint256 baseRate,
        uint256 optimalRate,
        uint256 maxRate,
        uint256 optimalUtilization
    ) external pure returns (uint256) {
        return InterestMath.calculateBorrowRateKinked(
            utilization,
            baseRate,
            optimalRate,
            maxRate,
            optimalUtilization
        );
    }

    function updateBorrowIndex(
        uint256 currentIndex,
        uint256 ratePerSecond,
        uint256 elapsedSeconds
    ) external pure returns (uint256) {
        return InterestMath.updateBorrowIndex(currentIndex, ratePerSecond, elapsedSeconds);
    }

    function calculateCurrentDebt(
        uint256 borrowedAmount,
        uint256 borrowIndexAtDeposit,
        uint256 currentBorrowIndex
    ) external pure returns (uint256) {
        return InterestMath.calculateCurrentDebt(
            borrowedAmount,
            borrowIndexAtDeposit,
            currentBorrowIndex
        );
    }
}
