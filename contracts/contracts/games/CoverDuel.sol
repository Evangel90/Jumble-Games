// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {RevealQueue} from "../lib/RevealQueue.sol";
import {IGameModule, ITournament} from "../interfaces/IJumble.sol";

/// @title CoverDuel (Game 3, the final)
/// @notice The 2 finalists face each other, each with 3 covers and 3 lives (D41). Every round both seal two
///         encrypted choices in one transaction (`move`): the cover they hide behind and the opponent's cover
///         they shoot at. When both are in (or the deadline passed), the round resolves: every choice is
///         reduced to a valid cover index (`rem`), a bot or a missing human gets choices drawn from encrypted
///         randomness, and the four values are queued for public decryption in one batch. Nobody, the
///         contract included, can read a move before both are sealed, and a sealed move can't be withheld.
///
///         A shot at the cover the opponent hid behind costs them a life.
///         - Rounds 1-4: 3 covers a side. From round 5: one cover a side is destroyed (2 left).
///         - A finalist at 0 lives loses. After round 8 the one with more lives wins.
///         - Sudden death (both lose their last life in the same round, or lives are level after round 8):
///           rounds continue, lives no longer change, and the first round where exactly one is hit decides.
///         - Round 12 still undecided: an encrypted coin, decrypted in that round's batch, decides.
///
///         Cover choices are indices into the side's standing covers, left to right from that side's own view.
///         Which cover is destroyed is public and only matters to the staging.
///         Ends the tournament through `reportAdvance` (Tournament emits TournamentFinished).
contract CoverDuel is ZamaEthereumConfig, RevealQueue, IGameModule {
    uint8 public constant SEATS = 8;
    uint8 public constant START_LIVES = 3;
    uint8 public constant COVERS = 3;
    /// @notice From this round on, one cover a side is destroyed.
    uint8 public constant BREAK_ROUND = 5;
    /// @notice After this round the finalist with more lives wins (level: sudden death).
    uint8 public constant ROUND_CAP = 8;
    /// @notice Last possible round: if it decides nothing, the coin does.
    uint8 public constant HARD_CAP = 12;
    uint8 public constant NO_COVER = 255;

    enum Phase {
        None,
        Playing,
        Revealing,
        Done
    }

    enum Ending {
        None,
        Knockout, // the loser ran out of lives
        Lives, // more lives after ROUND_CAP
        SuddenDeath, // the only one hit in a sudden-death round lost
        Coin // HARD_CAP reached
    }

    struct Game {
        Phase phase;
        uint8 round;
        uint8 submitted; // bit k: finalist k (human) has sealed a move this round
        uint8 bots; // seat bot mask
        uint8 champion; // seat (valid when Done)
        bool sudden; // sudden death: lives are frozen
        uint8[2] seats; // finalist seats, ascending
        uint8[2] lives;
        uint8[2] broken; // destroyed cover per side (0..2), NO_COVER before BREAK_ROUND
        address[2] players; // burner per finalist (address(0) for bots)
        euint8[2] hides; // raw encrypted inputs this round
        euint8[2] shots;
    }

    ITournament public immutable tournament;
    uint64 public immutable roundSeconds;
    /// @notice Extra seconds on a stage's first round (it opens under Game 2's last reveal, the set change
    ///         and this stage's intro).
    uint64 public constant FIRST_ROUND_GRACE = 45;

    mapping(uint256 roomId => Game) internal _games;

    event DuelStarted(uint256 indexed roomId, uint8 seat0, uint8 seat1);
    /// @param covers standing covers a side this round (3 or 2)
    /// @param broken0 finalist 0's destroyed cover (NO_COVER while all 3 stand); same for `broken1`
    event RoundOpened(
        uint256 indexed roomId,
        uint8 round,
        uint8 covers,
        uint8 broken0,
        uint8 broken1,
        bool sudden,
        uint64 deadline
    );
    event Sealed(uint256 indexed roomId, uint8 round, uint8 seat, bool auto_);
    event RoundResolved(uint256 indexed roomId, uint8 round, uint256 revealNonce);
    /// @notice Indices are into each side's standing covers. Finalist 1 is hit iff shot0 == hide1, and so on.
    event RoundRevealed(
        uint256 indexed roomId,
        uint8 round,
        uint8 hide0,
        uint8 shot0,
        uint8 hide1,
        uint8 shot1,
        uint8 lives0,
        uint8 lives1
    );
    event Champion(uint256 indexed roomId, uint8 seat, Ending ending);

    error NotTournament();
    error AlreadyStarted(uint256 roomId);
    error BadFinalists(uint8 alive);
    error NotPlaying(uint256 roomId);
    error PlayingClosed(uint256 roomId);
    error DeadlineNotPassed(uint256 roomId);
    error NotAFinalist(uint256 roomId, address player);

    constructor(ITournament tournament_, uint64 roundSeconds_) {
        tournament = tournament_;
        roundSeconds = roundSeconds_;
    }

    // ------------------------------------------------------------------ entry points

    /// @inheritdoc IGameModule
    /// @dev No FHE ops unless both finalists are bots (then round 1 resolves here).
    function onStageStart(uint256 roomId) external {
        if (msg.sender != address(tournament)) revert NotTournament();
        Game storage g = _games[roomId];
        if (g.phase != Phase.None) revert AlreadyStarted(roomId);
        g.bots = tournament.botMaskOf(roomId);
        _seatFinalists(roomId, g);
        g.lives = [START_LIVES, START_LIVES];
        g.broken = [NO_COVER, NO_COVER];
        emit DuelStarted(roomId, g.seats[0], g.seats[1]);
        _openRound(roomId, g);
    }

    /// @notice A human finalist seals this round's move: the cover to hide behind and the cover to shoot at
    ///         (any euint8; each is reduced modulo the standing covers at resolve). Resendable until the
    ///         round resolves. The last human finalist to seal resolves the round in this tx.
    function move(uint256 roomId, externalEuint8 hide, externalEuint8 shot, bytes calldata proof) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Playing) revert NotPlaying(roomId);
        if (block.timestamp > tournament.deadlineOf(roomId)) revert PlayingClosed(roomId);
        uint8 k = _finalistIndex(roomId, g);

        euint8 h = FHE.fromExternal(hide, proof);
        euint8 s = FHE.fromExternal(shot, proof);
        FHE.allowThis(h);
        FHE.allowThis(s);
        FHE.allow(h, msg.sender);
        FHE.allow(s, msg.sender);
        g.hides[k] = h;
        g.shots[k] = s;
        g.submitted |= uint8(1) << k;
        emit Sealed(roomId, g.round, g.seats[k], false);

        if (_humans(g) & ~g.submitted == 0) _resolve(roomId, g);
    }

    /// @notice After the deadline anyone may resolve: a human who did not move gets a random move (as a bot).
    function advance(uint256 roomId) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Playing) revert NotPlaying(roomId);
        if (block.timestamp <= tournament.deadlineOf(roomId)) revert DeadlineNotPassed(roomId);
        uint8 missing = _humans(g) & ~g.submitted;
        for (uint8 k = 0; k < 2; k++) {
            if ((missing >> k) & 1 == 1) emit Sealed(roomId, g.round, g.seats[k], true);
        }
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
            uint8[2] memory seats,
            uint8[2] memory lives,
            uint8[2] memory broken,
            uint8 covers,
            bool sudden,
            uint8 submitted,
            uint8 champion
        )
    {
        Game storage g = _games[roomId];
        return (g.phase, g.round, g.seats, g.lives, g.broken, _covers(g.round), g.sudden, g.submitted, g.champion);
    }

    /// @notice Finalist `idx`'s sealed inputs this round (raw, before reduction). Only they may user-decrypt.
    function moveHandles(uint256 roomId, uint8 idx) external view returns (euint8 hide, euint8 shot) {
        Game storage g = _games[roomId];
        return (g.hides[idx], g.shots[idx]);
    }

    // ------------------------------------------------------------------ game logic

    function _openRound(uint256 roomId, Game storage g) private {
        uint8 round = g.round + 1;
        g.round = round;
        g.submitted = 0;
        g.phase = Phase.Playing;
        if (round == BREAK_ROUND) {
            // Public: which cover goes is staging only (choices are indices into the standing covers).
            uint256 seed = uint256(keccak256(abi.encode(block.prevrandao, blockhash(block.number - 1), roomId)));
            g.broken = [uint8(seed % COVERS), uint8((seed >> 8) % COVERS)];
        }
        // Round 1 opens while browsers are still loading the stage or playing the last game's reveal.
        uint64 deadline = uint64(block.timestamp) + roundSeconds + (round == 1 ? FIRST_ROUND_GRACE : 0);
        tournament.setDeadline(roomId, deadline);
        emit RoundOpened(roomId, round, _covers(round), g.broken[0], g.broken[1], g.sudden, deadline);
        // Two bots: resolve right away.
        if (_humans(g) == 0) _resolve(roomId, g);
    }

    /// @dev FHE ops: per finalist 2 (rem, rem) for a sealed move or 4 (rand, rem, rand, rem) for a drawn one,
    ///      plus 1 (randEbool) in the HARD_CAP round. 4 to 9 in all.
    function _resolve(uint256 roomId, Game storage g) private {
        uint8 n = _covers(g.round);
        bool coin = g.round == HARD_CAP;
        bytes32[] memory handles = new bytes32[](coin ? 5 : 4);
        for (uint8 k = 0; k < 2; k++) {
            bool sealed_ = (g.submitted >> k) & 1 == 1;
            euint8 h = FHE.rem(sealed_ ? g.hides[k] : FHE.randEuint8(), n);
            euint8 s = FHE.rem(sealed_ ? g.shots[k] : FHE.randEuint8(), n);
            FHE.allowThis(h);
            FHE.allowThis(s);
            handles[2 * k] = FHE.toBytes32(h);
            handles[2 * k + 1] = FHE.toBytes32(s);
        }
        if (coin) {
            ebool c = FHE.randEbool();
            FHE.allowThis(c);
            handles[4] = FHE.toBytes32(c);
        }
        g.phase = Phase.Revealing;
        uint256 nonce = _queueReveal(roomId, handles);
        emit RoundResolved(roomId, g.round, nonce);
    }

    /// @dev Cleartexts: (uint8 hide0, uint8 shot0, uint8 hide1, uint8 shot1), plus (bool coin) in the
    ///      HARD_CAP round (true = finalist 0 wins).
    function _onRevealed(uint256 roomId, uint256, bytes calldata abiEncodedCleartexts) internal override {
        Game storage g = _games[roomId];
        uint8 hide0;
        uint8 shot0;
        uint8 hide1;
        uint8 shot1;
        bool coin;
        if (g.round == HARD_CAP) {
            (hide0, shot0, hide1, shot1, coin) = abi.decode(abiEncodedCleartexts, (uint8, uint8, uint8, uint8, bool));
        } else {
            (hide0, shot0, hide1, shot1) = abi.decode(abiEncodedCleartexts, (uint8, uint8, uint8, uint8));
        }
        // A finalist is hit when the other's shot is the cover they hid behind.
        (Ending ending, uint8 winner) = g.sudden
            ? _scoreSudden(shot1 == hide0, shot0 == hide1)
            : _score(g, shot1 == hide0, shot0 == hide1);
        emit RoundRevealed(roomId, g.round, hide0, shot0, hide1, shot1, g.lives[0], g.lives[1]);

        if (ending == Ending.None && g.round == HARD_CAP) (ending, winner) = (Ending.Coin, coin ? 0 : 1);
        if (ending == Ending.None) _openRound(roomId, g);
        else _finish(roomId, g, winner, ending);
    }

    /// @dev Sudden death: lives are frozen; the round decides only if exactly one finalist is hit.
    function _scoreSudden(bool hit0, bool hit1) private pure returns (Ending, uint8 winner) {
        if (hit0 == hit1) return (Ending.None, 0);
        return (Ending.SuddenDeath, hit0 ? 1 : 0);
    }

    /// @dev A normal round: takes the lives, then knockout, or lives at the cap, or sudden death from here on.
    function _score(Game storage g, bool hit0, bool hit1) private returns (Ending, uint8 winner) {
        if (hit0) g.lives[0] -= 1;
        if (hit1) g.lives[1] -= 1;
        uint8 l0 = g.lives[0];
        uint8 l1 = g.lives[1];
        if ((l0 == 0) != (l1 == 0)) return (Ending.Knockout, l0 == 0 ? 1 : 0);
        if (l0 == 0 || g.round >= ROUND_CAP) {
            if (l0 != l1) return (Ending.Lives, l0 > l1 ? 0 : 1);
            g.sudden = true;
        }
        return (Ending.None, 0);
    }

    function _finish(uint256 roomId, Game storage g, uint8 winnerIdx, Ending ending) private {
        uint8 seat = g.seats[winnerIdx];
        g.champion = seat;
        g.phase = Phase.Done;
        emit Champion(roomId, seat, ending);
        tournament.reportAdvance(roomId, uint8(1) << seat);
    }

    // ------------------------------------------------------------------ helpers

    function _covers(uint8 round) private pure returns (uint8) {
        return round >= BREAK_ROUND ? COVERS - 1 : COVERS;
    }

    /// @dev Records the 2 alive seats (ascending) and the burner address of each human finalist.
    function _seatFinalists(uint256 roomId, Game storage g) private {
        uint8 alive = tournament.aliveOf(roomId);
        uint8 n;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((alive >> i) & 1 == 0) continue;
            if (n == 2) revert BadFinalists(alive);
            g.seats[n] = i;
            if ((g.bots >> i) & 1 == 0) g.players[n] = tournament.playerOf(roomId, i);
            n++;
        }
        if (n != 2) revert BadFinalists(alive);
    }

    /// @dev Bit k set: finalist k is a human.
    function _humans(Game storage g) private view returns (uint8 mask) {
        if (g.players[0] != address(0)) mask |= 1;
        if (g.players[1] != address(0)) mask |= 2;
    }

    function _finalistIndex(uint256 roomId, Game storage g) private view returns (uint8) {
        if (msg.sender != address(0)) {
            if (g.players[0] == msg.sender) return 0;
            if (g.players[1] == msg.sender) return 1;
        }
        revert NotAFinalist(roomId, msg.sender);
    }
}
