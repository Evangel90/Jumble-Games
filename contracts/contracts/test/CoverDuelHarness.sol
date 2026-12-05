// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CoverDuel} from "../games/CoverDuel.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. Lets mock tests set the public duel state (lives, round, sudden death).
contract CoverDuelHarness is CoverDuel {
    constructor(ITournament tournament_, uint64 roundSeconds_) CoverDuel(tournament_, roundSeconds_) {}

    function forceLives(uint256 roomId, uint8 lives0, uint8 lives1) external {
        _games[roomId].lives = [lives0, lives1];
    }

    /// @dev Sets the current round number (the round stays open). From BREAK_ROUND on, covers 0 are "broken".
    function forceRound(uint256 roomId, uint8 round) external {
        Game storage g = _games[roomId];
        g.round = round;
        if (round >= BREAK_ROUND) g.broken = [0, 0];
    }

    function forceSudden(uint256 roomId, bool sudden) external {
        _games[roomId].sudden = sudden;
    }
}
