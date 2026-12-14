// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IGameModule, ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. A stand-in game module that ends its stage with any advancing set,
///         so tests can drive the real Tournament to the finish without playing every round.
contract StageSkipper is IGameModule {
    ITournament public immutable tournament;

    constructor(ITournament tournament_) {
        tournament = tournament_;
    }

    function onStageStart(uint256) external {}

    function advance(uint256 roomId, uint8 advancingMask) external {
        tournament.reportAdvance(roomId, advancingMask);
    }
}
