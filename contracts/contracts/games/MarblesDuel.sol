// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint8, ebool, externalEuint8, externalEbool} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {RevealQueue} from "../lib/RevealQueue.sol";
import {IGameModule, ITournament} from "../interfaces/IJumble.sol";

/// @title MarblesDuel (Game 3, the final)
/// @notice The 2 finalists start with 10 marbles each in encrypted pouches (D37). Each round one hides and one
///         guesses; roles alternate, and an encrypted coin (publicly decrypted once at stage start) picks the
///         first hider. Both moves are sealed encrypted inputs sent independently:
///         - the hider an amount (`hide`, euint8), clamped on-chain to 1..min(10, hiderPouch);
///         - the guesser a parity call (`guess`, ebool: true = odd).
///         Right (parity of the clamped amount matches the call): the guesser takes the amount from the hider.
///         Wrong: the guesser pays the hider min(amount, guesserPouch). Everything is computed with selects.
///
///         Public per round: right/wrong, plus one more bool in the same reveal batch:
///         - rounds 1-5: "a pouch is empty" (the game ends at once; only the side that paid can empty, so the
///           champion follows from right/wrong);
///         - round 6 (D8 cap): "finalist 0 wins" = pouch0 + tieCoin > 10. The pouches always sum to 20, so this is
///           "bigger pouch wins, a 10-10 tie goes to the hidden encrypted coin". The pouches themselves are never
///           decrypted publicly.
///         Each finalist may user-decrypt their own pouch (re-granted after every update) and, as hider, the
///         clamped vault amount. Ends the tournament through `reportAdvance` (Tournament emits TournamentFinished).
contract MarblesDuel is ZamaEthereumConfig, RevealQueue, IGameModule {
    uint8 public constant SEATS = 8;
    uint8 public constant START_MARBLES = 10;
    uint8 public constant TOTAL_MARBLES = 20;
    uint8 public constant MAX_HIDE = 10;
    uint8 public constant MAX_ROUNDS = 6;
    /// @notice Bots (and humans who miss the deadline) hide a uniform 1..BOT_MAX_HIDE (then pouch-clamped).
    uint8 public constant BOT_MAX_HIDE = 8;

    uint8 private constant HIDE_IN = 1;
    uint8 private constant GUESS_IN = 2;

    enum Phase {
        None,
        Coin, // waiting for the first-hider coin reveal
        Playing,
        Revealing,
        Done
    }

    struct Game {
        Phase phase;
        uint8 round;
        uint8 firstHider; // finalist index (0/1) who hides in odd rounds
        uint8 submitted; // HIDE_IN | GUESS_IN received from humans this round
        uint8 bots; // seat bot mask
        uint8 champion; // seat (valid when Done)
        uint8[2] seats; // finalist seats, ascending
        address[2] players; // burner per finalist (address(0) for bots)
        euint8[2] pouches;
        euint8 amount; // hider's raw encrypted input this round
        ebool guessOdd; // guesser's encrypted call this round
        euint8 vault; // last resolved clamped amount (hider may decrypt)
        euint8 tieCoin; // 0/1, never revealed on its own
    }

    ITournament public immutable tournament;
    uint64 public immutable roundSeconds;
    /// @notice Extra seconds on a stage's first round.
    uint64 public constant FIRST_ROUND_GRACE = 45;

    mapping(uint256 roomId => Game) internal _games;

    event DuelStarted(uint256 indexed roomId, uint8 seat0, uint8 seat1, uint256 coinNonce);
    event CoinFlipped(uint256 indexed roomId, uint8 firstHiderSeat);
    event RoundOpened(uint256 indexed roomId, uint8 round, uint8 hiderSeat, uint8 guesserSeat, uint64 deadline);
    event Hidden(uint256 indexed roomId, uint8 round, uint8 seat, bool auto_);
    event Guessed(uint256 indexed roomId, uint8 round, uint8 seat, bool auto_);
    event RoundResolved(uint256 indexed roomId, uint8 round, uint256 revealNonce);
    /// @notice `flag` = "a pouch is empty" in rounds 1-5, "finalist 0 wins" in round 6.
    event RoundRevealed(uint256 indexed roomId, uint8 round, uint8 hiderSeat, uint8 guesserSeat, bool right, bool flag);
    event Champion(uint256 indexed roomId, uint8 seat, bool emptiedPouch);

    error NotTournament();
    error AlreadyStarted(uint256 roomId);
    error BadFinalists(uint8 alive);
    error NotPlaying(uint256 roomId);
    error PlayingClosed(uint256 roomId);
    error DeadlineNotPassed(uint256 roomId);
    error NotYourRole(uint256 roomId, address player);

    constructor(ITournament tournament_, uint64 roundSeconds_) {
        tournament = tournament_;
        roundSeconds = roundSeconds_;
    }

    // ------------------------------------------------------------------ entry points

    /// @inheritdoc IGameModule
    /// @dev FHE ops: 4 (2 trivial pouches, randEbool coin, randEuint8(2) tie coin). The coin is queued for
    ///      public decryption; its `finalize` opens round 1.
    function onStageStart(uint256 roomId) external {
        if (msg.sender != address(tournament)) revert NotTournament();
        Game storage g = _games[roomId];
        if (g.phase != Phase.None) revert AlreadyStarted(roomId);
        g.bots = tournament.botMaskOf(roomId);
        _seatFinalists(roomId, g);

        for (uint8 k = 0; k < 2; k++) {
            euint8 p = FHE.asEuint8(START_MARBLES);
            _storePouch(g, k, p);
        }
        euint8 tie = FHE.randEuint8(2);
        FHE.allowThis(tie);
        g.tieCoin = tie;

        ebool coin = FHE.randEbool();
        FHE.allowThis(coin);
        g.phase = Phase.Coin;
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(coin);
        uint256 nonce = _queueReveal(roomId, handles);
        emit DuelStarted(roomId, g.seats[0], g.seats[1], nonce);
    }

    /// @notice The human hider seals an amount (any euint8; clamped to 1..min(10, pouch) at resolve).
    ///         Resendable until the round resolves.
    function hide(uint256 roomId, externalEuint8 amount, bytes calldata proof) external {
        Game storage g = _games[roomId];
        uint8 hider = _hiderIndex(g);
        _checkHuman(roomId, g, hider);
        euint8 a = FHE.fromExternal(amount, proof);
        FHE.allowThis(a);
        FHE.allow(a, msg.sender);
        g.amount = a;
        g.submitted |= HIDE_IN;
        emit Hidden(roomId, g.round, g.seats[hider], false);
        _maybeResolve(roomId, g);
    }

    /// @notice The human guesser seals a parity call (true = odd). Resendable until the round resolves.
    function guess(uint256 roomId, externalEbool odd, bytes calldata proof) external {
        Game storage g = _games[roomId];
        uint8 guesser = 1 - _hiderIndex(g);
        _checkHuman(roomId, g, guesser);
        ebool o = FHE.fromExternal(odd, proof);
        FHE.allowThis(o);
        FHE.allow(o, msg.sender);
        g.guessOdd = o;
        g.submitted |= GUESS_IN;
        emit Guessed(roomId, g.round, g.seats[guesser], false);
        _maybeResolve(roomId, g);
    }

    /// @notice After the deadline anyone may resolve: a human who did not move gets a random move (as a bot).
    function advance(uint256 roomId) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Playing) revert NotPlaying(roomId);
        if (block.timestamp <= tournament.deadlineOf(roomId)) revert DeadlineNotPassed(roomId);
        uint8 h = _hiderIndex(g);
        uint8 need = _humanRoles(g, h);
        if (need & HIDE_IN != 0 && g.submitted & HIDE_IN == 0) emit Hidden(roomId, g.round, g.seats[h], true);
        if (need & GUESS_IN != 0 && g.submitted & GUESS_IN == 0) emit Guessed(roomId, g.round, g.seats[1 - h], true);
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
            uint8 hiderSeat,
            uint8 guesserSeat,
            uint8 submitted,
            uint8 champion
        )
    {
        Game storage g = _games[roomId];
        uint8 h = _hiderIndex(g);
        return (g.phase, g.round, g.seats, g.seats[h], g.seats[1 - h], g.submitted, g.champion);
    }

    /// @notice Encrypted pouch of finalist `idx` (0 = lower seat). Only that finalist may user-decrypt it.
    function pouchHandle(uint256 roomId, uint8 idx) external view returns (euint8) {
        return _games[roomId].pouches[idx];
    }

    /// @notice Last resolved clamped vault amount. Only that round's hider may user-decrypt it.
    function vaultHandle(uint256 roomId) external view returns (euint8) {
        return _games[roomId].vault;
    }

    function tieCoinHandle(uint256 roomId) external view returns (euint8) {
        return _games[roomId].tieCoin;
    }

    // ------------------------------------------------------------------ game logic

    function _openRound(uint256 roomId, Game storage g) private {
        uint8 round = g.round + 1;
        g.round = round;
        g.submitted = 0;
        g.phase = Phase.Playing;
        // Round 1 opens while browsers are still loading the stage or playing the last game's reveal.
        uint64 deadline = uint64(block.timestamp) + roundSeconds + (round == 1 ? FIRST_ROUND_GRACE : 0);
        tournament.setDeadline(roomId, deadline);
        uint8 h = _hiderIndex(g);
        emit RoundOpened(roomId, round, g.seats[h], g.seats[1 - h], deadline);
        // Two bots: resolve right away.
        if (_humanRoles(g, h) == 0) _resolve(roomId, g);
    }

    function _maybeResolve(uint256 roomId, Game storage g) private {
        uint8 need = _humanRoles(g, _hiderIndex(g));
        if (need & ~g.submitted == 0) _resolve(roomId, g);
    }

    /// @dev FHE ops: 3 (clamp or bot draw) + 0/1 (bot call) + 3 (parity, right) + 6 (transfer) + 2 (flag) = 14-15.
    function _resolve(uint256 roomId, Game storage g) private {
        uint8 h = _hiderIndex(g);
        uint8 gi = 1 - h;
        euint8 hP = g.pouches[h];
        euint8 gP = g.pouches[gi];

        // Vault amount in 1..min(10, hiderPouch). The hider's pouch is >= 1 while the game runs.
        euint8 a;
        if (g.submitted & HIDE_IN != 0) {
            a = FHE.min(FHE.max(FHE.min(g.amount, MAX_HIDE), 1), hP);
        } else {
            a = FHE.min(FHE.add(FHE.randEuint8(BOT_MAX_HIDE), 1), hP);
        }
        ebool odd = g.submitted & GUESS_IN != 0 ? g.guessOdd : FHE.randEbool();
        ebool right = FHE.eq(FHE.asEbool(FHE.and(a, 1)), odd);

        // Marbles moved: the amount if right, else what the guesser can pay.
        euint8 moved = FHE.select(right, a, FHE.min(a, gP));
        euint8 gNew = FHE.select(right, FHE.add(gP, moved), FHE.sub(gP, moved));
        euint8 hNew = FHE.sub(TOTAL_MARBLES, gNew); // pouches always sum to 20
        _storePouch(g, gi, gNew);
        _storePouch(g, h, hNew);
        FHE.allowThis(a);
        if (g.players[h] != address(0)) FHE.allow(a, g.players[h]);
        g.vault = a;

        ebool flag;
        if (g.round < MAX_ROUNDS) {
            // gNew is 0 or 20 (someone is empty) iff gNew - 1 wraps above 18.
            flag = FHE.gt(FHE.sub(gNew, 1), 18);
        } else {
            // Finalist 0 wins iff pouch0 > 10, or pouch0 == 10 and the tie coin is 1.
            flag = FHE.gt(FHE.add(g.pouches[0], g.tieCoin), START_MARBLES);
        }
        FHE.allowThis(right);
        FHE.allowThis(flag);

        g.phase = Phase.Revealing;
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(right);
        handles[1] = FHE.toBytes32(flag);
        uint256 nonce = _queueReveal(roomId, handles);
        emit RoundResolved(roomId, g.round, nonce);
    }

    /// @dev Coin phase cleartext: (bool firstHiderIsFinalist1). Round cleartexts: (bool right, bool flag).
    function _onRevealed(uint256 roomId, uint256, bytes calldata abiEncodedCleartexts) internal override {
        Game storage g = _games[roomId];
        if (g.phase == Phase.Coin) {
            bool coin = abi.decode(abiEncodedCleartexts, (bool));
            g.firstHider = coin ? 1 : 0;
            emit CoinFlipped(roomId, g.seats[g.firstHider]);
            _openRound(roomId, g);
            return;
        }

        (bool right, bool flag) = abi.decode(abiEncodedCleartexts, (bool, bool));
        uint8 h = _hiderIndex(g);
        uint8 gi = 1 - h;
        emit RoundRevealed(roomId, g.round, g.seats[h], g.seats[gi], right, flag);

        if (g.round == MAX_ROUNDS) {
            _finish(roomId, g, flag ? 0 : 1, false);
        } else if (flag) {
            // Only the side that paid can be empty: the hider if the guess was right, else the guesser.
            _finish(roomId, g, right ? gi : h, true);
        } else {
            _openRound(roomId, g);
        }
    }

    function _finish(uint256 roomId, Game storage g, uint8 winnerIdx, bool emptied) private {
        uint8 seat = g.seats[winnerIdx];
        g.champion = seat;
        g.phase = Phase.Done;
        emit Champion(roomId, seat, emptied);
        tournament.reportAdvance(roomId, uint8(1) << seat);
    }

    // ------------------------------------------------------------------ helpers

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

    function _storePouch(Game storage g, uint8 idx, euint8 p) private {
        FHE.allowThis(p);
        if (g.players[idx] != address(0)) FHE.allow(p, g.players[idx]);
        g.pouches[idx] = p;
    }

    /// @dev Finalist index hiding this round: firstHider in odd rounds, the other in even rounds.
    function _hiderIndex(Game storage g) private view returns (uint8) {
        return g.round % 2 == 1 ? g.firstHider : 1 - g.firstHider;
    }

    /// @dev Roles (HIDE_IN / GUESS_IN) held by humans this round.
    function _humanRoles(Game storage g, uint8 h) private view returns (uint8 need) {
        if ((g.bots >> g.seats[h]) & 1 == 0) need |= HIDE_IN;
        if ((g.bots >> g.seats[1 - h]) & 1 == 0) need |= GUESS_IN;
    }

    function _checkHuman(uint256 roomId, Game storage g, uint8 idx) private view {
        if (g.phase != Phase.Playing) revert NotPlaying(roomId);
        if (block.timestamp > tournament.deadlineOf(roomId)) revert PlayingClosed(roomId);
        if (g.players[idx] != msg.sender || msg.sender == address(0)) revert NotYourRole(roomId, msg.sender);
    }
}
