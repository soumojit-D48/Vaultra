// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AggregatorV3Interface} from "./interfaces/AggregatorV3Interface.sol";
import {IPriceOracle} from "./interfaces/IPriceOracle.sol";

/// @title PriceOracle
/// @notice Chainlink-based price oracle for the Vaultra lending protocol.
/// @dev Wraps Chainlink AggregatorV3Interface feeds and adds staleness validation.
///      Only the owner can add feeds and configure staleness thresholds.
contract PriceOracle is IPriceOracle {
    // ─── Ownable (inline) ───

    address private _owner;

    modifier onlyOwner() {
        if (msg.sender != _owner) revert OwnableUnauthorizedAccount(msg.sender);
        _;
    }

    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    error OwnableUnauthorizedAccount(address account);

    // ─── Storage ───

    /// @dev asset address => Chainlink feed address.
    mapping(address => address) private _priceFeeds;

    /// @dev asset address => staleness threshold in seconds.
    mapping(address => uint256) private _stalenessThresholds;

    /// @dev Default staleness threshold: 1 hour (3600s).
    uint256 public constant DEFAULT_STALENESS_THRESHOLD = 3600;

    /// @dev Ordered list of supported assets for enumeration.
    address[] private _supportedAssets;

    // ─── Events ───

    event AssetFeedSet(address indexed asset, address feed, uint256 stalenessThreshold);
    event StalenessThresholdUpdated(address indexed asset, uint256 oldThreshold, uint256 newThreshold);
    event AssetFeedRemoved(address indexed asset);

    // ─── Errors ───

    error AssetNotSupported();
    error FeedNotConfigured();
    error StalePrice(address asset, uint256 updatedAt, uint256 threshold);
    error NegativePrice(address asset, int256 price);
    error ZeroPrice(address asset);

    // ─── Constructor ───

    constructor() {
        _owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    // ─── Admin Functions ───

    function owner() external view returns (address) {
        return _owner;
    }

    function transferOwnership(address newOwner) external onlyOwner {
        if (newOwner == address(0)) revert FeedNotConfigured();
        address oldOwner = _owner;
        _owner = newOwner;
        emit OwnershipTransferred(oldOwner, newOwner);
    }

    /// @notice Add or update a price feed for an asset.
    /// @param asset The ERC20 token address.
    /// @param feed The Chainlink AggregatorV3 price feed address.
    /// @param stalenessThreshold Max age of price data in seconds (0 = use default).
    function setAssetFeed(address asset, address feed, uint256 stalenessThreshold) external onlyOwner {
        if (asset == address(0) || feed == address(0)) revert FeedNotConfigured();

        uint256 threshold = stalenessThreshold == 0 ? DEFAULT_STALENESS_THRESHOLD : stalenessThreshold;

        bool isNew = _priceFeeds[asset] == address(0);
        _priceFeeds[asset] = feed;
        _stalenessThresholds[asset] = threshold;

        if (isNew) {
            _supportedAssets.push(asset);
        }

        emit AssetFeedSet(asset, feed, threshold);
    }

    /// @notice Update the staleness threshold for an existing asset.
    /// @param asset The ERC20 token address.
    /// @param newThreshold New staleness threshold in seconds.
    function setStalenessThreshold(address asset, uint256 newThreshold) external onlyOwner {
        if (_priceFeeds[asset] == address(0)) revert AssetNotSupported();

        uint256 oldThreshold = _stalenessThresholds[asset];
        _stalenessThresholds[asset] = newThreshold;
        emit StalenessThresholdUpdated(asset, oldThreshold, newThreshold);
    }

    /// @notice Remove a price feed for an asset.
    /// @param asset The ERC20 token address.
    function removeAssetFeed(address asset) external onlyOwner {
        if (_priceFeeds[asset] == address(0)) revert AssetNotSupported();

        delete _priceFeeds[asset];
        delete _stalenessThresholds[asset];

        for (uint256 i = 0; i < _supportedAssets.length; i++) {
            if (_supportedAssets[i] == asset) {
                _supportedAssets[i] = _supportedAssets[_supportedAssets.length - 1];
                _supportedAssets.pop();
                break;
            }
        }

        emit AssetFeedRemoved(asset);
    }

    // ─── IPriceOracle Implementation ───

    /// @inheritdoc IPriceOracle
    function getAssetPrice(address asset) external view returns (uint256 price, uint256 updatedAt) {
        address feed = _priceFeeds[asset];
        if (feed == address(0)) revert FeedNotConfigured();

        (, int256 answer,, uint256 _updatedAt,) = AggregatorV3Interface(feed).latestRoundData();
        if (answer < 0) revert NegativePrice(asset, answer);
        if (answer == 0) revert ZeroPrice(asset);

        uint256 threshold = _stalenessThresholds[asset];
        if (block.timestamp - _updatedAt > threshold) {
            revert StalePrice(asset, _updatedAt, threshold);
        }

        return (uint256(answer), _updatedAt);
    }

    /// @inheritdoc IPriceOracle
    function getAssetsPrices(address[] calldata assets)
        external
        view
        returns (uint256[] memory prices, uint256[] memory updatedAts)
    {
        prices = new uint256[](assets.length);
        updatedAts = new uint256[](assets.length);

        for (uint256 i = 0; i < assets.length; i++) {
            address feed = _priceFeeds[assets[i]];
            if (feed == address(0)) revert FeedNotConfigured();

            (, int256 answer,, uint256 _updatedAt,) = AggregatorV3Interface(feed).latestRoundData();
            if (answer < 0) revert NegativePrice(assets[i], answer);
            if (answer == 0) revert ZeroPrice(assets[i]);

            uint256 threshold = _stalenessThresholds[assets[i]];
            if (block.timestamp - _updatedAt > threshold) {
                revert StalePrice(assets[i], _updatedAt, threshold);
            }

            prices[i] = uint256(answer);
            updatedAts[i] = _updatedAt;
        }
    }

    /// @inheritdoc IPriceOracle
    function isPriceStale(address asset) external view returns (bool) {
        address feed = _priceFeeds[asset];
        if (feed == address(0)) return false;

        (, , , uint256 _updatedAt, ) = AggregatorV3Interface(feed).latestRoundData();
        uint256 threshold = _stalenessThresholds[asset];
        return block.timestamp - _updatedAt > threshold;
    }

    /// @inheritdoc IPriceOracle
    function getStalenessThreshold(address asset) external view returns (uint256) {
        return _stalenessThresholds[asset];
    }

    /// @inheritdoc IPriceOracle
    function getPriceFeed(address asset) external view returns (address) {
        return _priceFeeds[asset];
    }

    /// @inheritdoc IPriceOracle
    function getSupportedAssets() external view returns (address[] memory) {
        return _supportedAssets;
    }
}
