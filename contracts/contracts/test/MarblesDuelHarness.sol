// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8} from "@fhevm/solidity/lib/FHE.sol";
import {MarblesDuel} from "../games/MarblesDuel.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @notice TEST ONLY - never deploy. Lets mock tests set the encrypted pouches (keeping the 20-marble total the
///         contract relies on) and the hidden tie coin.
contract MarblesDuelHarness is MarblesDuel {
    constructor(ITournament tournament_, uint64 roundSeconds_) MarblesDuel(tournament_, roundSeconds_) {}

    /// @param pouch0 marbles of finalist 0 (lower seat); finalist 1 gets 20 - pouch0.
    function forcePouches(uint256 roomId, uint8 pouch0) external {
        Game storage g = _games[roomId];
        for (uint8 k = 0; k < 2; k++) {
            euint8 p = FHE.asEuint8(k == 0 ? pouch0 : TOTAL_MARBLES - pouch0);
            FHE.allowThis(p);
            if (g.players[k] != address(0)) FHE.allow(p, g.players[k]);
            g.pouches[k] = p;
        }
    }

    function forceTieCoin(uint256 roomId, uint8 value) external {
        euint8 c = FHE.asEuint8(value);
        FHE.allowThis(c);
        _games[roomId].tieCoin = c;
    }
}
