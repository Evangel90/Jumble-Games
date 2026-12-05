// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, euint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {RevealQueue} from "../lib/RevealQueue.sol";
import {IGameModule, ITournament} from "../interfaces/IJumble.sol";

/// @title TrapdoorFloor (Game 1)
/// @notice 8 seats on a 4 x 8 floor of 32 tiles. The floor is one encrypted euint32 bitmask
///         (bit t = 1: tile t is a trapdoor) that nobody can read. Every pick is public (D33, D34).
///
///         Round flow (one round = 2 transactions, D25):
///         - Round open (inside `onStageStart` or the previous `finalize`): fresh encrypted trapdoors are
///           OR'd into the floor (AND of 3 random words = 1/8 per tile in rounds 1-2, AND of 2 = 1/4 from
///           round 3, D31), and every alive bot takes a public tile from public randomness: distinct, never
///           a hole, about 40% stay on the tile that held last round.
///         - Humans call `pick(room, tile)` (resubmittable). Holes and bot tiles are rejected; humans may
///           share a tile with each other (D29). The last alive human's pick resolves the round in the same
///           tx; after the deadline anyone may call `advance(room)`, which auto-picks for missing humans.
///         - Resolve: `verdict = floor AND occupiedTiles` (one scalar FHE op) plus one random word for the
///           second-chance wheel (D30). Both are queued for public decryption in one batch.
///         - `finalize` (RevealQueue): seat i fell iff bit tiles[i] of the verdict is 1. Those tiles become
///           holes. More than 4 survivors: the next round opens in the same tx. Exactly 4: they advance.
///           Fewer than 4: the wheel spins once per empty place among this round's fallers, then 4 advance.
///
///         The verdict word only exposes floor bits at tiles somebody stood on, which is exactly what the
///         per-seat fell/survived results reveal. The rest of the floor stays encrypted.
contract TrapdoorFloor is ZamaEthereumConfig, RevealQueue, IGameModule {
    uint8 public constant SEATS = 8;
    uint8 public constant TILES = 32;
    uint8 public constant ADVANCING = 4;
    uint8 public constant NO_TILE = 255;
    uint8 public constant BOT_STAY_PERCENT = 40;
    /// @notice From this round on, fresh trapdoors are the AND of 2 random words (1 in 4), not 3 (D31).
    uint8 public constant FAST_TRAPS_FROM_ROUND = 3;

    enum Phase {
        None,
        Picking,
        Revealing,
        Done
    }

    struct Game {
        Phase phase;
        uint8 round;
        uint8 alive; // seats still on the floor
        uint8 bots; // seats played by bots
        uint8 picked; // human seats with a pick this round
        uint32 holes; // tiles where someone fell (public, persist all game)
        uint32 botTiles; // tiles taken by bots this round
        uint8[8] tiles; // this round's tile per seat (NO_TILE = none); survivors keep theirs between rounds
        euint32 floor; // encrypted trapdoor bitmask
    }

    ITournament public immutable tournament;
    uint64 public immutable roundSeconds;
    /// @notice Extra seconds on a stage's first round (browsers are loading the stage and playing its intro).
    uint64 public constant FIRST_ROUND_GRACE = 15;

    mapping(uint256 roomId => Game) internal _games;

    event RoundOpened(
        uint256 indexed roomId,
        uint8 round,
        uint64 deadline,
        uint8 alive,
        uint8[8] botTiles,
        uint32 holes
    );
    event Picked(uint256 indexed roomId, uint8 round, uint8 seat, uint8 tile, bool auto_);
    event RoundResolved(uint256 indexed roomId, uint8 round, uint256 revealNonce, uint8[8] tiles, uint32 occupied);
    event RoundRevealed(
        uint256 indexed roomId,
        uint8 round,
        uint32 trapsHit,
        uint8 fell,
        uint8 survivors,
        uint32 holes
    );
    /// @notice Second-chance wheel (D30). `winners` in spin order; spin k uses byte k of `wheelRandom`.
    event WheelSpun(uint256 indexed roomId, uint8 round, uint8 fallers, uint8[] winners, uint32 wheelRandom);
    event GameOver(uint256 indexed roomId, uint8 advancing);

    error NotTournament();
    error AlreadyStarted(uint256 roomId);
    error NotPicking(uint256 roomId);
    error PickingClosed(uint256 roomId);
    error DeadlineNotPassed(uint256 roomId);
    error NotAliveHuman(uint256 roomId, address player);
    error BadTile(uint8 tile);
    error TileIsHole(uint8 tile);
    error TileHasBot(uint8 tile);
    error NoFreeTile();

    constructor(ITournament tournament_, uint64 roundSeconds_) {
        tournament = tournament_;
        roundSeconds = roundSeconds_;
    }

    // ------------------------------------------------------------------ entry points

    /// @inheritdoc IGameModule
    function onStageStart(uint256 roomId) external {
        if (msg.sender != address(tournament)) revert NotTournament();
        Game storage g = _games[roomId];
        if (g.phase != Phase.None) revert AlreadyStarted(roomId);
        g.alive = tournament.aliveOf(roomId);
        g.bots = tournament.botMaskOf(roomId);
        g.tiles = [NO_TILE, NO_TILE, NO_TILE, NO_TILE, NO_TILE, NO_TILE, NO_TILE, NO_TILE];
        _openRound(roomId, g);
    }

    /// @notice A human seat picks a public tile. Can be resent to change the tile until the round resolves.
    ///         The last alive human to pick resolves the round in this tx.
    function pick(uint256 roomId, uint8 tile) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Picking) revert NotPicking(roomId);
        if (block.timestamp > tournament.deadlineOf(roomId)) revert PickingClosed(roomId);
        (bool isSeat, uint8 seat) = tournament.seatOf(roomId, msg.sender);
        uint8 bit = uint8(1) << seat;
        if (!isSeat || (g.alive & ~g.bots & bit) == 0) revert NotAliveHuman(roomId, msg.sender);
        if (tile >= TILES) revert BadTile(tile);
        if ((g.holes >> tile) & 1 == 1) revert TileIsHole(tile);
        if ((g.botTiles >> tile) & 1 == 1) revert TileHasBot(tile);

        g.tiles[seat] = tile;
        g.picked |= bit;
        emit Picked(roomId, g.round, seat, tile, false);

        if (g.alive & ~g.bots & ~g.picked == 0) _resolve(roomId, g);
    }

    /// @notice After the deadline, anyone may resolve the round: missing humans get a random free tile
    ///         (not a hole, not a bot's tile).
    function advance(uint256 roomId) external {
        Game storage g = _games[roomId];
        if (g.phase != Phase.Picking) revert NotPicking(roomId);
        if (block.timestamp <= tournament.deadlineOf(roomId)) revert DeadlineNotPassed(roomId);

        uint8 missing = g.alive & ~g.bots & ~g.picked;
        uint32 free = ~(g.holes | g.botTiles);
        uint256 seed = _publicSeed(roomId, g.round, 1);
        for (uint8 i = 0; i < SEATS; i++) {
            if ((missing >> i) & 1 == 0) continue;
            uint8 tile = _randomFreeTile(free, uint256(keccak256(abi.encode(seed, i))));
            g.tiles[i] = tile;
            emit Picked(roomId, g.round, i, tile, true);
        }
        g.picked |= missing;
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
            uint8 alive,
            uint8 bots,
            uint8 picked,
            uint32 holes,
            uint32 botTiles,
            uint8[8] memory tiles
        )
    {
        Game storage g = _games[roomId];
        return (g.phase, g.round, g.alive, g.bots, g.picked, g.holes, g.botTiles, g.tiles);
    }

    /// @notice The encrypted floor handle. Nobody is granted access to it except this contract.
    function floorHandle(uint256 roomId) external view returns (euint32) {
        return _games[roomId].floor;
    }

    // ------------------------------------------------------------------ round logic

    /// @dev FHE ops: 5 in round 1 (3 rand + 2 and), 6 in round 2 (+1 or), 4 from round 3 (2 rand, and, or).
    function _openRound(uint256 roomId, Game storage g) private {
        uint8 round = g.round + 1;
        g.round = round;

        euint32 fresh = FHE.and(FHE.randEuint32(), FHE.randEuint32());
        if (round < FAST_TRAPS_FROM_ROUND) fresh = FHE.and(fresh, FHE.randEuint32());
        euint32 floor_ = round == 1 ? fresh : FHE.or(g.floor, fresh);
        FHE.allowThis(floor_);
        g.floor = floor_;

        uint8[8] memory tiles = _placeBots(roomId, g);
        g.picked = 0;
        g.phase = Phase.Picking;
        // Round 1 opens while browsers are still loading the stage or playing the last game's reveal.
        uint64 deadline = uint64(block.timestamp) + roundSeconds + (round == 1 ? FIRST_ROUND_GRACE : 0);
        tournament.setDeadline(roomId, deadline);
        emit RoundOpened(roomId, round, deadline, g.alive, tiles, g.holes);

        // No alive humans left (they all fell): the bots' round resolves right away.
        if (g.alive & ~g.bots == 0) _resolve(roomId, g);
    }

    /// @dev Public bot picks (D33): distinct, never a hole; a bot whose tile held last round stays with
    ///      probability BOT_STAY_PERCENT. Human tiles are cleared for the new round.
    function _placeBots(uint256 roomId, Game storage g) private returns (uint8[8] memory tiles) {
        uint8[8] memory prev = g.tiles;
        uint8 aliveBots = g.alive & g.bots;
        uint256 seed = _publicSeed(roomId, g.round, 0);
        uint32 taken = g.holes;
        uint8 placed;

        for (uint8 i = 0; i < SEATS; i++) {
            tiles[i] = NO_TILE;
            if ((aliveBots >> i) & 1 == 0 || prev[i] == NO_TILE) continue;
            uint32 bit = uint32(1) << prev[i];
            if (taken & bit != 0) continue;
            if (uint256(keccak256(abi.encode(seed, i, "stay"))) % 100 < BOT_STAY_PERCENT) {
                tiles[i] = prev[i];
                taken |= bit;
                placed |= uint8(1) << i;
            }
        }
        for (uint8 i = 0; i < SEATS; i++) {
            if ((aliveBots >> i) & 1 == 0 || (placed >> i) & 1 == 1) continue;
            uint8 tile = _randomFreeTile(~taken, uint256(keccak256(abi.encode(seed, i, "move"))));
            tiles[i] = tile;
            taken |= uint32(1) << tile;
        }

        g.tiles = tiles;
        g.botTiles = taken & ~g.holes;
    }

    /// @dev The fall check. FHE ops: 1 scalar AND + 1 rand.
    function _resolve(uint256 roomId, Game storage g) private {
        uint8[8] memory tiles = g.tiles;
        uint32 occupied;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((g.alive >> i) & 1 == 1) occupied |= uint32(1) << tiles[i];
        }

        euint32 verdict = FHE.and(g.floor, occupied);
        euint32 wheel = FHE.randEuint32();
        FHE.allowThis(verdict);
        FHE.allowThis(wheel);

        g.phase = Phase.Revealing;
        bytes32[] memory handles = new bytes32[](2);
        handles[0] = FHE.toBytes32(verdict);
        handles[1] = FHE.toBytes32(wheel);
        uint256 nonce = _queueReveal(roomId, handles);
        emit RoundResolved(roomId, g.round, nonce, tiles, occupied);
    }

    /// @dev Applies a verified verdict. Cleartexts: (uint32 trapsHit, uint32 wheelRandom).
    function _onRevealed(uint256 roomId, uint256, bytes calldata abiEncodedCleartexts) internal override {
        Game storage g = _games[roomId];
        (uint32 trapsHit, uint32 wheelRandom) = abi.decode(abiEncodedCleartexts, (uint32, uint32));

        uint8[8] memory tiles = g.tiles;
        uint8 alive = g.alive;
        uint8 fell;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((alive >> i) & 1 == 1 && (trapsHit >> tiles[i]) & 1 == 1) fell |= uint8(1) << i;
        }
        uint8 survivors = alive & ~fell;
        uint32 holes = g.holes | trapsHit;
        g.holes = holes;
        emit RoundRevealed(roomId, g.round, trapsHit, fell, survivors, holes);

        uint8 count = _popcount8(survivors);
        if (count > ADVANCING) {
            g.alive = survivors;
            if (fell != 0) tournament.setAlive(roomId, survivors);
            _openRound(roomId, g);
            return;
        }

        uint8 advancing = survivors;
        if (count < ADVANCING) advancing |= _spinWheel(roomId, g.round, fell, ADVANCING - count, wheelRandom);
        g.alive = advancing;
        g.phase = Phase.Done;
        emit GameOver(roomId, advancing);
        tournament.reportAdvance(roomId, advancing);
    }

    /// @dev Second-chance wheel (D30): `places` spins over this round's fallers, listed in seat order.
    ///      Spin k takes byte k of the random word modulo the fallers still on the wheel; the winner leaves
    ///      the wheel (the rest keep their order).
    function _spinWheel(
        uint256 roomId,
        uint8 round,
        uint8 fallers,
        uint8 places,
        uint32 wheelRandom
    ) private returns (uint8 won) {
        uint8[8] memory wheel;
        uint8 len;
        for (uint8 i = 0; i < SEATS; i++) {
            if ((fallers >> i) & 1 == 1) wheel[len++] = i;
        }
        uint8[] memory winners = new uint8[](places);
        for (uint8 k = 0; k < places; k++) {
            uint8 idx = uint8((wheelRandom >> (8 * k)) & 0xFF) % len;
            uint8 seat = wheel[idx];
            winners[k] = seat;
            won |= uint8(1) << seat;
            for (uint8 j = idx; j + 1 < len; j++) wheel[j] = wheel[j + 1];
            len--;
        }
        emit WheelSpun(roomId, round, fallers, winners, wheelRandom);
    }

    // ------------------------------------------------------------------ helpers

    /// @dev Public randomness for bot and auto picks. Knowing it reveals nothing about the encrypted floor.
    function _publicSeed(uint256 roomId, uint8 round, uint8 purpose) private view returns (uint256) {
        return uint256(keccak256(abi.encode(blockhash(block.number - 1), block.prevrandao, roomId, round, purpose)));
    }

    /// @dev Uniform choice among the set bits of `free`.
    function _randomFreeTile(uint32 free, uint256 rnd) private pure returns (uint8) {
        uint8 n = _popcount32(free);
        if (n == 0) revert NoFreeTile();
        uint8 k = uint8(rnd % n);
        for (uint8 t = 0; t < TILES; t++) {
            if ((free >> t) & 1 == 1) {
                if (k == 0) return t;
                k--;
            }
        }
        revert NoFreeTile();
    }

    function _popcount32(uint32 x) private pure returns (uint8 n) {
        while (x != 0) {
            x &= x - 1;
            n++;
        }
    }

    function _popcount8(uint8 x) private pure returns (uint8 n) {
        while (x != 0) {
            x &= x - 1;
            n++;
        }
    }
}
