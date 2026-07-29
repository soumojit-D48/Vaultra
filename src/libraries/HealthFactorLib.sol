// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title HealthFactorLib
/// @notice Library for computing and evaluating health factors in the lending pool.
/// @dev All values use WAD (1e18 = 1.0) fixed-point arithmetic.
///
/// Health Factor formula:
///   HF = (collateralValueUsd * liquidationThreshold) / borrowValueUsd
///
/// Edge cases:
///   - borrowValueUsd == 0 → returns type(uint256).max (no debt = infinitely healthy)
///   - collateralValueUsd == 0 → returns 0 (no collateral = instant liquidation)
library HealthFactorLib {
    uint256 private constant WAD = 1e18;
    uint256 private constant MAX_UINT256 = type(uint256).max;

    /// @notice Calculate the health factor for a position.
    /// @param collateralValueUsd Total collateral value in USD (WAD).
    /// @param borrowValueUsd Total borrow value in USD (WAD).
    /// @param liquidationThreshold The market's liquidation threshold (WAD, e.g., 0.8e18).
    /// @return healthFactor The health factor in WAD (1e18 = exactly liquidatable).
    /// @return isHealthy True if healthFactor >= WAD.
    function calculateHealthFactor(
        uint256 collateralValueUsd,
        uint256 borrowValueUsd,
        uint256 liquidationThreshold
    ) internal pure returns (uint256 healthFactor, bool isHealthy) {
        if (borrowValueUsd == 0) {
            return (MAX_UINT256, true);
        }
        if (collateralValueUsd == 0) {
            return (0, false);
        }

        healthFactor = (collateralValueUsd * liquidationThreshold) / borrowValueUsd;
        isHealthy = healthFactor >= WAD;
    }

    /// @notice Check if a position is eligible for liquidation.
    /// @param healthFactor The position's current health factor (WAD).
    /// @return True if the position can be liquidated (HF < 1e18).
    function isLiquidatable(uint256 healthFactor) internal pure returns (bool) {
        return healthFactor < WAD;
    }

    /// @notice Calculate the maximum borrow amount a position can support.
    /// @param collateralValueUsd Total collateral value in USD (WAD).
    /// @param collateralFactor The market's collateral factor / max LTV (WAD, e.g., 0.75e18).
    /// @return maxBorrowUsd Maximum borrow value in USD (WAD).
    function calculateMaxBorrow(uint256 collateralValueUsd, uint256 collateralFactor)
        internal
        pure
        returns (uint256 maxBorrowUsd)
    {
        return (collateralValueUsd * collateralFactor) / WAD;
    }

    /// @notice Calculate collateral value from deposited amount and price.
    /// @param amount The deposited amount (in asset's smallest unit).
    /// @param priceUsd The asset's USD price (Chainlink format, 8 decimals).
    /// @param decimals The asset's ERC20 decimals.
    /// @return collateralValueUsd The collateral value in WAD.
    function calculateCollateralValue(uint256 amount, uint256 priceUsd, uint8 decimals)
        internal
        pure
        returns (uint256 collateralValueUsd)
    {
        // priceUsd has 8 decimals, amount has `decimals` decimals
        // result should be in WAD (18 decimals)
        // formula: amount * priceUsd / 10^decimals * 10^10
        // simplified: amount * priceUsd * 1e10 / 10^decimals
        // But to avoid overflow, we use: amount * priceUsd / 10^(decimals - 10)
        // Actually: amount * priceUsd gives (decimals + 8) decimals
        // We need 18 decimals, so multiply by 1e(18 - decimals - 8) = 1e(10 - decimals)
        if (decimals >= 10) {
            return (amount * priceUsd) / (10 ** (decimals - 10));
        } else {
            return (amount * priceUsd) * (10 ** (10 - decimals));
        }
    }
}
