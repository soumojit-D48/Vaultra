// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title MockV3Aggregator
/// @notice Mock Chainlink AggregatorV3Interface for testing PriceOracle.
/// @dev Allows simulating fresh, stale, negative, and zero price scenarios.
///      NOT part of the protocol — test-only helper.
contract MockV3Aggregator {
    uint8 public immutable decimals;
    string public description;
    uint256 public immutable version;

    int256 public latestAnswer;
    uint256 public latestTimestamp;
    uint256 public latestRound;

    mapping(uint80 => int256) public getAnswer;
    mapping(uint80 => uint256) public getTimestamp;
    mapping(uint80 => uint256) private getStartedAt;

    constructor(uint8 _decimals, int256 _initialAnswer) {
        decimals = _decimals;
        description = "v0.8/tests/MockV3Aggregator.sol";
        version = 1;
        _updateRoundData(1, _initialAnswer, block.timestamp);
    }

    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        return (uint80(latestRound), latestAnswer, block.timestamp, latestTimestamp, uint80(latestRound));
    }

    function getRoundData(uint80 _roundId)
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        return (
            _roundId,
            getAnswer[_roundId],
            getStartedAt[_roundId],
            getTimestamp[_roundId],
            _roundId
        );
    }

    function updateAnswer(int256 _answer) external {
        latestRound++;
        _updateRoundData(uint80(latestRound), _answer, block.timestamp);
    }

    function updateRoundData(uint80 _roundId, int256 _answer, uint256 _timestamp) external {
        _updateRoundData(_roundId, _answer, _timestamp);
    }

    function updateTimestamp(uint256 _timestamp) external {
        latestTimestamp = _timestamp;
    }

    function setDecimals(uint8) external pure {
        // decimals is immutable, this is a no-op for API compatibility
        revert("decimals is immutable");
    }

    function _updateRoundData(uint80 _roundId, int256 _answer, uint256 _timestamp) internal {
        latestRound = _roundId;
        latestAnswer = _answer;
        latestTimestamp = _timestamp;
        getAnswer[_roundId] = _answer;
        getTimestamp[_roundId] = _timestamp;
        getStartedAt[_roundId] = block.timestamp;
    }
}
