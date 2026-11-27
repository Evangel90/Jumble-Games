// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice What a game module exposes to the Tournament.
interface IGameModule {
    /// @notice Called by the Tournament when a room enters this module's stage.
    function onStageStart(uint256 roomId) external;
}

/// @notice What a game module needs from the Tournament.
interface ITournament {
    function stageOf(uint256 roomId) external view returns (uint8);
    function aliveOf(uint256 roomId) external view returns (uint8);
    function botMaskOf(uint256 roomId) external view returns (uint8);
    function seatOf(uint256 roomId, address player) external view returns (bool isSeat, uint8 seat);
    /// @notice The burner address seated at `seat` (address(0) for a bot seat).
    function playerOf(uint256 roomId, uint8 seat) external view returns (address);
    function deadlineOf(uint256 roomId) external view returns (uint64);

    function setAlive(uint256 roomId, uint8 aliveMask) external;
    function setDeadline(uint256 roomId, uint64 deadline) external;
    function reportAdvance(uint256 roomId, uint8 advancingMask) external;
}
