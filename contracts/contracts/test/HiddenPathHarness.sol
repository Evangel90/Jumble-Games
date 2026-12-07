// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {HiddenPath} from "../games/HiddenPath.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. Lets mock tests replace the encrypted path and the bots' encrypted choices
///         with known values, so steps, bot moves, crossings and the round cap can be forced.
contract HiddenPathHarness is HiddenPath {
    /// @dev Bots with a forced column, per room (seat bitmask), and that column.
    mapping(uint256 roomId => uint8 seats) public forced;
    mapping(uint256 roomId => euint8[8]) private _forcedCol;

    constructor(ITournament tournament_, uint64 roundSeconds_) HiddenPath(tournament_, roundSeconds_) {}

    /// @param bands band start per row, each 0..6 (the pillars `band` and `band + 1` are safe).
    function forcePath(uint256 roomId, uint8[5] calldata bands) external {
        for (uint8 r = 0; r < ROWS; r++) {
            euint8 b = FHE.asEuint8(bands[r]);
            FHE.allowThis(b);
            _games[roomId].band[r] = b;
        }
    }

    /// @notice From now on this bot steps on exactly `column` every round (until `setMemory`).
    function forceAnchor(uint256 roomId, uint8 seat, uint8 column) external {
        euint8 a = FHE.asEuint8(column);
        FHE.allowThis(a);
        _forcedCol[roomId][seat] = a;
        forced[roomId] |= uint8(1) << seat;
    }

    /// @notice Sets the column a bot means to try next and lets it choose for itself again.
    function setMemory(uint256 roomId, uint8 seat, uint8 column) external {
        euint8 a = FHE.asEuint8(column);
        FHE.allowThis(a);
        _games[roomId].anchors[seat] = a;
        forced[roomId] &= ~(uint8(1) << seat);
    }

    /// @notice A bot's planned next column (mock tests debug-decrypt it).
    function memoryHandle(uint256 roomId, uint8 seat) external view returns (euint8) {
        return _games[roomId].anchors[seat];
    }

    function _botColumn(uint256 roomId, Game storage g, uint8 i) internal override returns (euint8) {
        if ((forced[roomId] >> i) & 1 == 1) return _forcedCol[roomId][i];
        return super._botColumn(roomId, g, i);
    }
}
