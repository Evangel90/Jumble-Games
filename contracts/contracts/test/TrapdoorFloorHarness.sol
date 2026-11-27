// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint32} from "@fhevm/solidity/lib/FHE.sol";
import {TrapdoorFloor} from "../games/TrapdoorFloor.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. Lets mock tests replace the encrypted floor with a known value so
///         they can force falls (e.g. an overshoot that triggers the second-chance wheel).
contract TrapdoorFloorHarness is TrapdoorFloor {
    constructor(ITournament tournament_, uint64 roundSeconds_) TrapdoorFloor(tournament_, roundSeconds_) {}

    function forceFloor(uint256 roomId, uint32 value) external {
        euint32 f = FHE.asEuint32(value);
        FHE.allowThis(f);
        _games[roomId].floor = f;
    }
}
