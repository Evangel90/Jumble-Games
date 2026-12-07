// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, euint32, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {RevealQueue} from "../lib/RevealQueue.sol";
import {IGameModule, ITournament} from "../interfaces/IJumble.sol";

/// @title HiddenPath (Game 2)
/// @notice 4 runners cross 8 columns x 5 rows of pillars (D6, D35, D52). The path is encrypted: per row a hidden
///         *band start* `b` in 0..6, drifting at most 2 columns from the previous row. The two pillars `b` and
///         `b + 1` are safe, so every row has exactly 2 safe pillars: column `c` is safe iff
///         `(c - b) mod 256 <= 1`, which also turns any off-board column (8..255) into a miss without an extra
///         range check.
///
///         Round flow (one round = 2 transactions, as in Game 1):
///         - Round open (inside `onStageStart` or the previous `finalize`): sets the deadline.
///         - Every active human sends `step(room, encryptedColumn, proof)` for their next row (resubmittable).
///           Columns are encrypted inputs and are never decrypted publicly. The last active human's step
///           resolves the round in the same tx; after the deadline anyone may call `advance(room)`, which draws
///           a random encrypted column for every human who missed it.
///         - Resolve: each step is checked on ciphertexts. Every human also gets a private **hint**, an ebool
///           only they can decrypt: is the path to the right of the column I stepped on? It is computed here,
///           when the round can no longer change, so it can't be used to try a column and take it back.
///           A bot plays by the same information (see `_botStep`). The "advanced" bits of all runners are
///           packed into the low byte of one euint32 whose upper 24 bits are fresh randomness (the tie-break
///           priority, D5/D30). That single handle is the round's only public reveal.
///         - `finalize` (RevealQueue): advancing runners move one row. The first 2 to cross (5 rows) go to
///           Game 3. If more cross in one round than places are left, the wheel picks among them. After 10
///           rounds (D8, D52) the furthest runners fill the places, ties by the wheel.
///         - Scan (once per runner per game): a private test of one pillar, decrypted for that player only.
///         - At game end the path is made publicly decryptable for the replay (`PathPublished`).
contract HiddenPath is ZamaEthereumConfig, RevealQueue, IGameModule {
    uint8 public constant SEATS = 8;
    uint8 public constant COLUMNS = 8;
    uint8 public constant ROWS = 5;
    uint8 public constant ADVANCING = 2;
    uint8 public constant MAX_ROUNDS = 10;
    /// @notice Safe pillars per row: the band start and the pillar to its right.
    uint8 public constant SAFE_WIDTH = 2;
    /// @notice After a miss a bot moves this many columns towards the path (the band's width, so it can't
    ///         step over it).
    uint8 public constant BOT_STRIDE = 2;

    enum Phase {
        None,
        Picking,
        Revealing,
        Done
    }

    struct Game {
        Phase phase;
        uint8 round;
        uint8 runners; // the 4 seats in Game 2
        uint8 bots; // seats played by bots
        uint8 crossed; // runners that crossed AND took a place (at most 2)
        uint8 stepping; // runners stepping this round (runners not yet across)
        uint8 submitted; // human seats with a step this round
        uint8 scanned; // seats that used their scan
        uint8[8] rows; // rows crossed per seat (0..5); public
        euint8[5] band; // encrypted band start (centre - 1) per row
        euint8[8] picks; // this round's encrypted column per seat
        euint8[8] anchors; // bot memory: the column it means to try next
        ebool[8] hints; // last round's hint per human seat: is the path to the right? (theirs alone)
        ebool[8] scans; // scan result per seat (user-decryptable by that player only)
    }

    ITournament public immutable tournament;
    uint64 public immutable roundSeconds;
    /// @notice Extra seconds on a stage's first round (it opens under Game 1's last reveal, the set change
    ///         and this stage's intro).
    uint64 public constant FIRST_ROUND_GRACE = 60;

    mapping(uint256 roomId => Game) internal _games;

    event PathDrawn(uint256 indexed roomId);
    event RoundOpened(uint256 indexed roomId, uint8 round, uint64 deadline, uint8 stepping, uint8[8] rows);
    /// @notice A runner locked in a step (`auto_`: random column drawn after the deadline). The column stays
    ///         encrypted; see `pickHandle` (user-decryptable by that player only).
    event Stepped(uint256 indexed roomId, uint8 round, uint8 seat, bool auto_);
    /// @notice A human's private hint for this round's step (decryptable by that player only): true = the path
    ///         is to the right of the column they stepped on. Only tells them something if they missed.
    event Hinted(uint256 indexed roomId, uint8 round, uint8 seat, bytes32 hint);
    event Scanned(uint256 indexed roomId, uint8 seat, uint8 row, bytes32 result);
    event RoundResolved(uint256 indexed roomId, uint8 round, uint256 revealNonce, uint8 stepping);
    event RoundRevealed(uint256 indexed roomId, uint8 round, uint8 advanced, uint8[8] rows, uint8 crossed);
    /// @notice Tie-break wheel: `winners` in spin order; spin k uses byte k+1 of the revealed word.
    event WheelSpun(uint256 indexed roomId, uint8 round, uint8 candidates, uint8[] winners, uint32 random);
    event PathPublished(uint256 indexed roomId, bytes32[5] bands);
    event GameOver(uint256 indexed roomId, uint8 advancing);

    error NotTournament();
    error AlreadyStarted(uint256 roomId);
    error NotPicking(uint256 roomId);
    error NotLive(uint256 roomId);
    error PickingClosed(uint256 roomId);
    error DeadlineNotPassed(uint256 roomId);
    error NotActiveHuman(uint256 roomId, address player);
    error ScanUsed(uint256 roomId, uint8 seat);
    error BadRow(uint8 row);

    constructor(ITournament tournament_, uint64 roundSeconds_) {
        tournament = tournament_;
        roundSeconds = roundSeconds_;
    }

    // ------------------------------------------------------------------ entry points

    /// @inheritdoc IGameModule
    /// @dev FHE ops: 26 for the path (+ a bots-only resolve).
    function onStageStart(uint256 roomId) external {
        if (msg.sender != address(tournament)) revert NotTournament();
        Game storage g = _games[roomId];
        if (g.phase != Phase.None) revert AlreadyStarted(roomId);
        g.runners = tournament.aliveOf(roomId);
        g.bots = tournament.botMaskOf(roomId);
        _drawPath(g);
        emit PathDrawn(roomId);

        _openRound(roomId, g);
    }

    /// @notice An active human locks in an encrypted column (0..7) for their next row. Resendable until the
    ///         round resolves. The last active human to step resolves the round in this tx.
    function step(uint256 roomId, externalEuint8 column, bytes calldata proof) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Picking) revert NotPicking(roomId);
        if (block.timestamp > tournament.deadlineOf(roomId)) revert PickingClosed(roomId);
        uint8 seat = _activeHuman(roomId, g);

        euint8 col = FHE.fromExternal(column, proof);
        FHE.allowThis(col);
        FHE.allow(col, msg.sender);
        g.picks[seat] = col;
        g.submitted |= uint8(1) << seat;
        emit Stepped(roomId, g.round, seat, false);

        if (g.stepping & ~g.bots & ~g.submitted == 0) _resolve(roomId, g);
    }

    /// @notice Once per game: privately tests one pillar (`row` public, column encrypted) in a row the runner
    ///         has not crossed yet. The result is an ebool only the caller (and this contract) may decrypt.
    ///         FHE ops: 2 (sub, le).
    function scan(uint256 roomId, uint8 row, externalEuint8 column, bytes calldata proof) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Picking && g.phase != Phase.Revealing) revert NotLive(roomId);
        uint8 seat = _activeHuman(roomId, g);
        uint8 bit = uint8(1) << seat;
        if (g.scanned & bit != 0) revert ScanUsed(roomId, seat);
        if (row < g.rows[seat] || row >= ROWS) revert BadRow(row);

        euint8 col = FHE.fromExternal(column, proof);
        ebool safe = _isSafe(col, g.band[row]);
        FHE.allowThis(safe);
        FHE.allow(safe, msg.sender);
        g.scans[seat] = safe;
        g.scanned |= bit;
        emit Scanned(roomId, seat, row, FHE.toBytes32(safe));
    }

    /// @notice After the deadline anyone may resolve the round: every active human who did not step gets a
    ///         random encrypted column (0..7), which they alone may decrypt (so their hint means something).
    function advance(uint256 roomId) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Picking) revert NotPicking(roomId);
        if (block.timestamp <= tournament.deadlineOf(roomId)) revert DeadlineNotPassed(roomId);

        uint8 missing = g.stepping & ~g.bots & ~g.submitted;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((missing >> i) & 1 == 0) continue;
            euint8 col = FHE.randEuint8(COLUMNS);
            FHE.allowThis(col);
            FHE.allow(col, tournament.playerOf(roomId, i));
            g.picks[i] = col;
            emit Stepped(roomId, g.round, i, true);
        }
        g.submitted |= missing;
        _resolve(roomId, g);
    }

    // ------------------------------------------------------------------ views

    function getGame(
        uint256 roomId
    )
        external
        view
        returns (
            Phase phase,
            uint8 round,
            uint8 runners,
            uint8 bots,
            uint8 crossed,
            uint8 stepping,
            uint8 submitted,
            uint8 scanned,
            uint8[8] memory rows
        )
    {
        Game storage g = _games[roomId];
        return (g.phase, g.round, g.runners, g.bots, g.crossed, g.stepping, g.submitted, g.scanned, g.rows);
    }

    /// @notice Encrypted band start (centre - 1) per row. Only this contract may use them until the game ends,
    ///         then they are publicly decryptable for the replay.
    function pathHandles(uint256 roomId) external view returns (euint8[5] memory) {
        return _games[roomId].band;
    }

    /// @notice This round's encrypted column of `seat` (user-decryptable by that player only).
    function pickHandle(uint256 roomId, uint8 seat) external view returns (euint8) {
        return _games[roomId].picks[seat];
    }

    /// @notice The hint for the last resolved step of `seat` (user-decryptable by that player only).
    function hintHandle(uint256 roomId, uint8 seat) external view returns (ebool) {
        return _games[roomId].hints[seat];
    }

    /// @notice The scan result of `seat` (user-decryptable by that player only).
    function scanHandle(uint256 roomId, uint8 seat) external view returns (ebool) {
        return _games[roomId].scans[seat];
    }

    // ------------------------------------------------------------------ game logic

    /// @dev Row 0: b = rand % 7. Row r+1: b' = clamp(b + (rand % 5) - 2, 0, 6), computed as
    ///      min(max(b + d, 2), 8) - 2 so nothing underflows. FHE ops: 2 + 4 x 6 = 26.
    function _drawPath(Game storage g) private {
        uint8 starts = COLUMNS - SAFE_WIDTH + 1;
        euint8 b = FHE.rem(FHE.randEuint8(), starts);
        FHE.allowThis(b);
        g.band[0] = b;
        for (uint8 r = 1; r < ROWS; r++) {
            euint8 t = FHE.add(b, FHE.rem(FHE.randEuint8(), 5));
            b = FHE.sub(FHE.min(FHE.max(t, 2), starts + 1), 2);
            FHE.allowThis(b);
            g.band[r] = b;
        }
    }

    function _openRound(uint256 roomId, Game storage g) private {
        uint8 round = g.round + 1;
        g.round = round;
        g.submitted = 0;
        g.stepping = g.runners & ~g.crossed;
        g.phase = Phase.Picking;
        // Round 1 opens while browsers are still loading the stage or playing the last game's reveal.
        uint64 deadline = uint64(block.timestamp) + roundSeconds + (round == 1 ? FIRST_ROUND_GRACE : 0);
        tournament.setDeadline(roomId, deadline);
        emit RoundOpened(roomId, round, deadline, g.stepping, g.rows);

        // No active humans: the bots' round resolves right away.
        if (g.stepping & ~g.bots == 0) _resolve(roomId, g);
    }

    /// @dev FHE ops: 2 (rand, and) + 6 per human (sub, le, lt, cast, shl, or) + up to 15 per bot (`_botStep`).
    function _resolve(uint256 roomId, Game storage g) private {
        uint8 stepping = g.stepping;
        uint8 round = g.round;
        // Low byte: advanced bits (filled below). Upper 24 bits: tie-break randomness.
        euint32 verdict = FHE.and(FHE.randEuint32(), uint32(0xFFFFFF00));
        for (uint8 i = 0; i < SEATS; i++) {
            if ((stepping >> i) & 1 == 0) continue;
            ebool ok;
            if ((g.bots >> i) & 1 == 1) {
                ok = _botStep(roomId, g, i);
            } else {
                euint8 band = g.band[g.rows[i]];
                ok = _isSafe(g.picks[i], band);
                // The hint, for this player's eyes only. An off-board column reads as "to the left".
                ebool right = FHE.lt(g.picks[i], band);
                FHE.allowThis(right);
                FHE.allow(right, tournament.playerOf(roomId, i));
                g.hints[i] = right;
                emit Hinted(roomId, round, i, FHE.toBytes32(right));
            }
            euint32 b = FHE.asEuint32(ok);
            if (i > 0) b = FHE.shl(b, i);
            verdict = FHE.or(verdict, b);
        }
        FHE.allowThis(verdict);

        g.phase = Phase.Revealing;
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(verdict);
        uint256 nonce = _queueReveal(roomId, handles);
        emit RoundResolved(roomId, round, nonce, stepping);
    }

    /// @dev A bot steps, then plans its next step from the same two facts a human gets: did the pillar hold,
    ///      and if not, which way is the path. Held: it means to try that column again on the next row. Missed:
    ///      it moves BOT_STRIDE columns towards the path. The band is BOT_STRIDE wide, so that move can't step
    ///      over it, and a bot always closes in: it can't be stranded. FHE ops: 2 (sub, le) + lt + add + sub +
    ///      2 selects = 7, plus the column.
    function _botStep(uint256 roomId, Game storage g, uint8 i) private returns (ebool ok) {
        euint8 band = g.band[g.rows[i]];
        euint8 col = _botColumn(roomId, g, i);
        ok = _isSafe(col, band);
        // col - BOT_STRIDE is only chosen when the path is to the left, where col >= 2.
        euint8 towards = FHE.select(FHE.lt(col, band), FHE.add(col, BOT_STRIDE), FHE.sub(col, BOT_STRIDE));
        euint8 next = FHE.select(ok, col, towards);
        FHE.allowThis(next);
        g.anchors[i] = next;
    }

    /// @dev A bot's column. Round 1 (nothing known yet): a uniform random column, so every band is equally
    ///      likely to be hit. After that: the column it planned, but it is not a machine: a quarter of the time
    ///      it lands one column to the left, a quarter one to the right (two random bits, kept on the board at
    ///      the left edge so nothing wraps below 0). FHE ops: 1, or 5 (2 rand, add, max, sub).
    function _botColumn(uint256, Game storage g, uint8 i) internal virtual returns (euint8) {
        if (g.round == 1) return FHE.randEuint8(COLUMNS);
        euint8 left = FHE.randEuint8(2);
        euint8 t = FHE.add(g.anchors[i], FHE.randEuint8(2));
        return FHE.sub(FHE.max(t, left), left);
    }

    /// @dev Safe iff col - bandStart (mod 256) is below SAFE_WIDTH. FHE ops: 2.
    function _isSafe(euint8 col, euint8 bandStart) private returns (ebool) {
        return FHE.le(FHE.sub(col, bandStart), SAFE_WIDTH - 1);
    }

    /// @dev Cleartext: (uint32 verdict). Low byte = advanced seats; bytes 1..3 = wheel randomness.
    function _onRevealed(uint256 roomId, uint256, bytes calldata abiEncodedCleartexts) internal override {
        Game storage g = _games[roomId];
        uint32 verdict = abi.decode(abiEncodedCleartexts, (uint32));
        uint8 advanced = uint8(verdict) & g.stepping;
        uint32 rnd = verdict >> 8;

        uint8 justCrossed;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((advanced >> i) & 1 == 0) continue;
            uint8 row = g.rows[i] + 1;
            g.rows[i] = row;
            if (row == ROWS) justCrossed |= uint8(1) << i;
        }

        uint8 places = ADVANCING - _popcount8(g.crossed);
        uint8 crossed = g.crossed;
        if (_popcount8(justCrossed) <= places) {
            crossed |= justCrossed;
        } else {
            crossed |= _spinWheel(roomId, g.round, justCrossed, places, rnd);
        }
        g.crossed = crossed;
        emit RoundRevealed(roomId, g.round, advanced, g.rows, crossed);

        if (_popcount8(crossed) == ADVANCING) {
            _endGame(roomId, g, crossed);
        } else if (g.round == MAX_ROUNDS) {
            _endGame(roomId, g, crossed | _furthest(roomId, g, crossed, rnd));
        } else {
            _openRound(roomId, g);
        }
    }

    /// @dev Round cap (D8): the furthest runners not yet across fill the remaining places; a tie at the cut
    ///      is broken by the wheel. (Runners can only be across here if they already hold a place.)
    function _furthest(uint256 roomId, Game storage g, uint8 crossed, uint32 rnd) private returns (uint8 won) {
        uint8 places = ADVANCING - _popcount8(crossed);
        uint8 candidates = g.runners & ~crossed;
        for (uint8 level = ROWS; level > 0 && places > 0; level--) {
            uint8 group;
            for (uint8 i = 0; i < SEATS; i++) {
                if ((candidates >> i) & 1 == 1 && g.rows[i] == level - 1) group |= uint8(1) << i;
            }
            uint8 n = _popcount8(group);
            if (n == 0) continue;
            if (n <= places) {
                won |= group;
                places -= n;
            } else {
                won |= _spinWheel(roomId, g.round, group, places, rnd);
                places = 0;
            }
        }
    }

    function _endGame(uint256 roomId, Game storage g, uint8 advancing) private {
        g.phase = Phase.Done;
        bytes32[5] memory bands;
        for (uint8 r = 0; r < ROWS; r++) {
            FHE.makePubliclyDecryptable(g.band[r]);
            bands[r] = FHE.toBytes32(g.band[r]);
        }
        emit PathPublished(roomId, bands);
        emit GameOver(roomId, advancing);
        tournament.reportAdvance(roomId, advancing);
    }

    /// @dev Same wheel as Game 1 (D30): candidates in seat order; spin k takes byte k of `rnd` modulo the
    ///      candidates still on the wheel, and the winner leaves the wheel.
    function _spinWheel(
        uint256 roomId,
        uint8 round,
        uint8 candidates,
        uint8 places,
        uint32 rnd
    ) private returns (uint8 won) {
        uint8[8] memory wheel;
        uint8 len;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((candidates >> i) & 1 == 1) wheel[len++] = i;
        }
        uint8[] memory winners = new uint8[](places);
        for (uint8 k = 0; k < places; k++) {
            uint8 idx = uint8((rnd >> (8 * k)) & 0xFF) % len;
            uint8 seat = wheel[idx];
            winners[k] = seat;
            won |= uint8(1) << seat;
            for (uint8 j = idx; j + 1 < len; j++) wheel[j] = wheel[j + 1];
            len--;
        }
        emit WheelSpun(roomId, round, candidates, winners, rnd);
    }

    // ------------------------------------------------------------------ helpers

    /// @dev The caller's seat if it is a human runner still on the path.
    function _activeHuman(uint256 roomId, Game storage g) private view returns (uint8 seat) {
        bool isSeat;
        (isSeat, seat) = tournament.seatOf(roomId, msg.sender);
        uint8 active = g.runners & ~g.bots & ~g.crossed;
        if (!isSeat || (active >> seat) & 1 == 0 || g.rows[seat] >= ROWS) revert NotActiveHuman(roomId, msg.sender);
    }

    function _popcount8(uint8 x) private pure returns (uint8 n) {
        while (x != 0) {
            x &= x - 1;
            n++;
        }
    }
}
