// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IPriceOracle
/// @notice Interface for the Vaultra price oracle contract.
/// @dev Wraps Chainlink's AggregatorV3Interface to provide USD-denominated prices
///      for all supported assets. Handles staleness checks and price validation.
///
/// @dev Design decisions:
///
/// **Staleness threshold (PRD §10 #2):**
/// Oracle data is considered stale if `block.timestamp - updatedAt > 3600` (1 hour).
/// This threshold is chosen because:
/// - Sepolia blocks can be irregular, so per-block staleness is too aggressive.
/// - 1 hour provides a reasonable freshness guarantee for a learning project.
/// - Production protocols typically use 1-4 hour thresholds.
/// The threshold is configurable by the admin for different feeds.
///
/// **Price format:**
/// Prices are returned as uint256 in USD with 8 decimals (matching Chainlink's
/// native format, e.g., ETH/USD = 200000000000 = $2000.00). This avoids
/// unnecessary scaling and keeps the interface aligned with Chainlink.
///
/// **Negative price protection:**
/// The oracle reverts if the Chainlink feed returns a negative price, which
/// should never happen for legitimate assets but is a defensive check against
/// feed malfunctions.
interface IPriceOracle {
    /// @notice Get the USD price of a single asset.
    /// @param asset The ERC20 token address to query.
    /// @return price The USD price in Chainlink format (8 decimals).
    /// @return updatedAt The timestamp of the last price update.
    /// @dev Reverts if the asset has no price feed or the feed is stale.
    ///      Reverts if the price is negative or zero.
    function getAssetPrice(address asset) external view returns (uint256 price, uint256 updatedAt);

    /// @notice Get the USD prices of multiple assets in a single call.
    /// @param assets An array of ERC20 token addresses to query.
    /// @return prices An array of USD prices (8 decimals each).
    /// @return updatedAts An array of timestamps for each price.
    /// @dev Reverts if any asset has no price feed or the feed is stale.
    ///      More gas-efficient than calling getAssetPrice in a loop.
    function getAssetsPrices(address[] calldata assets)
        external
        view
        returns (uint256[] memory prices, uint256[] memory updatedAts);

    /// @notice Check if an asset's price feed is currently stale.
    /// @param asset The ERC20 token address to check.
    /// @return True if the feed exists and is stale, false otherwise.
    /// @dev Returns false if the asset has no feed (not the same as stale).
    function isPriceStale(address asset) external view returns (bool);

    /// @notice Get the staleness threshold for a specific asset's feed.
    /// @param asset The ERC20 token address.
    /// @return The staleness threshold in seconds.
    /// @dev Returns 0 if the asset has no configured feed.
    function getStalenessThreshold(address asset) external view returns (uint256);

    /// @notice Get the Chainlink price feed address for an asset.
    /// @param asset The ERC20 token address.
    /// @return feed The Chainlink AggregatorV3 contract address.
    /// @dev Returns address(0) if no feed is configured.
    function getPriceFeed(address asset) external view returns (address feed);

    /// @notice Get all supported asset addresses.
    /// @return An array of ERC20 token addresses with configured price feeds.
    function getSupportedAssets() external view returns (address[] memory);
}
