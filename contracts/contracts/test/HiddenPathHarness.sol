// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {HiddenPath} from "../games/HiddenPath.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. Lets mock tests replace the encrypted path and the bots' encrypted memory
///         with known values, so steps, bot moves, crossings and the round cap can be forced.
contract HiddenPathHarness is HiddenPath {
    constructor(ITournament tournament_, uint64 roundSeconds_) HiddenPath(tournament_, roundSeconds_) {}

    /// @param bands band start (centre - 1) per row, each 0..5.
    function forcePath(uint256 roomId, uint8[5] calldata bands) external {
        for (uint8 r = 0; r < ROWS; r++) {
            euint8 b = FHE.asEuint8(bands[r]);
            FHE.allowThis(b);
            _games[roomId].band[r] = b;
        }
    }

    /// @notice A bot's next pick is anchor - 1 .. anchor + 1.
    function forceAnchor(uint256 roomId, uint8 seat, uint8 value) external {
        euint8 a = FHE.asEuint8(value);
        FHE.allowThis(a);
        _games[roomId].anchors[seat] = a;
    }
}
