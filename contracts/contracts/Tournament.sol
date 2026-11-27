// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IGameModule, ITournament} from "./interfaces/IJumble.sol";

/// @title Tournament
/// @notice Room bookkeeping for Jumble Games: 8 seats (a human burner address or a bot), the current
///         stage, the alive set and the current phase deadline. Holds no encrypted state.
///         Game modules (one per stage) run the games and are the only contracts allowed to change the
///         alive set, the deadline, or move a room to the next stage (`reportAdvance`).
/// @dev Stages: 0 = lobby, 1 = Trapdoor Floor, 2 = Hidden Path, 3 = Marbles Duel, 4 = finished.
///      Seat masks are uint8 bitmasks: bit i = seat i.
contract Tournament is ITournament {
    uint8 public constant SEATS = 8;
    uint8 public constant STAGE_LOBBY = 0;
    uint8 public constant LAST_STAGE = 3;
    uint8 public constant STAGE_FINISHED = 4;

    struct Room {
        address host;
        uint8 stage;
        bool stageStarted;
        uint8 humanCount;
        uint8 alive; // seats still in the tournament
        uint8 botMask; // seats played by bots
        uint64 deadline; // current phase deadline (unix seconds), 0 = none
        address[8] players; // burner address per seat (address(0) for bots)
    }

    address public immutable admin;
    uint256 public roomCount;

    /// @notice Game module per stage (1..3).
    mapping(uint8 stage => address module) public moduleOf;

    mapping(uint256 roomId => Room) private _rooms;
    /// @dev seat index + 1, so 0 means "not seated".
    mapping(uint256 roomId => mapping(address player => uint8 seatPlusOne)) private _seatOf;

    event ModuleSet(uint8 indexed stage, address module);
    event RoomCreated(uint256 indexed roomId, address indexed host, bool practice);
    event SeatTaken(uint256 indexed roomId, uint8 seat, address player);
    event StageStarted(uint256 indexed roomId, uint8 stage, uint8 alive, uint8 botMask);
    event AliveChanged(uint256 indexed roomId, uint8 alive);
    event DeadlineSet(uint256 indexed roomId, uint8 stage, uint64 deadline);
    event Advanced(uint256 indexed roomId, uint8 fromStage, uint8 advancing);
    event TournamentFinished(uint256 indexed roomId, uint8 winners);

    error NotAdmin();
    error BadStage(uint8 stage);
    error NoModule(uint8 stage);
    error NotStageModule(address caller);
    error NotInLobby(uint256 roomId);
    error RoomFull(uint256 roomId);
    error AlreadySeated(uint256 roomId, address player);
    error NotHost(uint256 roomId);
    error UnknownRoom(uint256 roomId);
    error StageAlreadyStarted(uint256 roomId);
    error NotASubset(uint8 current, uint8 proposed);

    constructor() {
        admin = msg.sender;
    }

    // ------------------------------------------------------------------ admin

    /// @notice Registers the game module for a stage (1..3).
    function setModule(uint8 stage, address module) external {
        if (msg.sender != admin) revert NotAdmin();
        if (stage == 0 || stage > LAST_STAGE) revert BadStage(stage);
        moduleOf[stage] = module;
        emit ModuleSet(stage, module);
    }

    // ------------------------------------------------------------------ rooms

    /// @notice Creates a multiplayer lobby. The caller (a burner) takes seat 0.
    function createRoom() external returns (uint256 roomId) {
        roomId = _newRoom(false);
        _seat(roomId, msg.sender);
    }

    /// @notice Takes the next free seat in a lobby.
    function joinRoom(uint256 roomId) external returns (uint8 seat) {
        Room storage r = _room(roomId);
        if (r.stage != STAGE_LOBBY) revert NotInLobby(roomId);
        return _seat(roomId, msg.sender);
    }

    /// @notice Host fills the empty seats with bots and starts Game 1.
    function startRoom(uint256 roomId) external {
        Room storage r = _room(roomId);
        if (r.host != msg.sender) revert NotHost(roomId);
        if (r.stage != STAGE_LOBBY) revert NotInLobby(roomId);
        r.botMask = uint8(0xFF << r.humanCount);
        r.alive = 0xFF;
        _enterStage(roomId, 1);
    }

    /// @notice Practice: the caller plays seat 0 against bots, starting directly at `stage`.
    ///         Stage 1 has 8 seats, stage 2 has 4, stage 3 has 2.
    function createPracticeRoom(uint8 stage) external returns (uint256 roomId) {
        if (stage == 0 || stage > LAST_STAGE) revert BadStage(stage);
        roomId = _newRoom(true);
        _seat(roomId, msg.sender);
        Room storage r = _room(roomId);
        r.botMask = 0xFE;
        r.alive = uint8((uint256(1) << (SEATS >> (stage - 1))) - 1);
        _enterStage(roomId, stage);
    }

    /// @notice Starts the room's current stage if its module was not registered when the room got there.
    ///         Lets Games 2 and 3 plug in later without stranding rooms.
    function startStage(uint256 roomId) external {
        Room storage r = _room(roomId);
        if (r.stage == STAGE_LOBBY || r.stage == STAGE_FINISHED) revert BadStage(r.stage);
        if (r.stageStarted) revert StageAlreadyStarted(roomId);
        if (moduleOf[r.stage] == address(0)) revert NoModule(r.stage);
        _enterStage(roomId, r.stage);
    }

    // ------------------------------------------------------------------ module hooks

    /// @notice The current stage's module removes eliminated seats (can only shrink the alive set).
    function setAlive(uint256 roomId, uint8 aliveMask) external {
        Room storage r = _onlyStageModule(roomId);
        if (aliveMask & ~r.alive != 0) revert NotASubset(r.alive, aliveMask);
        r.alive = aliveMask;
        emit AliveChanged(roomId, aliveMask);
    }

    /// @notice The current stage's module publishes the current phase deadline.
    function setDeadline(uint256 roomId, uint64 deadline) external {
        Room storage r = _onlyStageModule(roomId);
        r.deadline = deadline;
        emit DeadlineSet(roomId, r.stage, deadline);
    }

    /// @notice The current stage's module ends its stage: `advancingMask` seats go to the next stage.
    function reportAdvance(uint256 roomId, uint8 advancingMask) external {
        Room storage r = _onlyStageModule(roomId);
        if (advancingMask & ~r.alive != 0) revert NotASubset(r.alive, advancingMask);
        uint8 from = r.stage;
        r.alive = advancingMask;
        r.deadline = 0;
        emit AliveChanged(roomId, advancingMask);
        emit Advanced(roomId, from, advancingMask);

        if (from == LAST_STAGE) {
            r.stage = STAGE_FINISHED;
            r.stageStarted = false;
            emit TournamentFinished(roomId, advancingMask);
        } else {
            _enterStage(roomId, from + 1);
        }
    }

    // ------------------------------------------------------------------ views

    function stageOf(uint256 roomId) external view returns (uint8) {
        return _rooms[roomId].stage;
    }

    function aliveOf(uint256 roomId) external view returns (uint8) {
        return _rooms[roomId].alive;
    }

    function botMaskOf(uint256 roomId) external view returns (uint8) {
        return _rooms[roomId].botMask;
    }

    function deadlineOf(uint256 roomId) external view returns (uint64) {
        return _rooms[roomId].deadline;
    }

    function seatOf(uint256 roomId, address player) external view returns (bool isSeat, uint8 seat) {
        uint8 s = _seatOf[roomId][player];
        if (s == 0) return (false, 0);
        return (true, s - 1);
    }

    function playerOf(uint256 roomId, uint8 seat) external view returns (address) {
        if (seat >= SEATS) return address(0);
        return _rooms[roomId].players[seat];
    }

    function getRoom(
        uint256 roomId
    )
        external
        view
        returns (
            address host,
            uint8 stage,
            bool stageStarted,
            uint8 alive,
            uint8 botMask,
            uint64 deadline,
            address[8] memory players
        )
    {
        Room storage r = _rooms[roomId];
        return (r.host, r.stage, r.stageStarted, r.alive, r.botMask, r.deadline, r.players);
    }

    // ------------------------------------------------------------------ internal

    function _newRoom(bool practice) private returns (uint256 roomId) {
        roomId = ++roomCount;
        _rooms[roomId].host = msg.sender;
        emit RoomCreated(roomId, msg.sender, practice);
    }

    function _seat(uint256 roomId, address player) private returns (uint8 seat) {
        Room storage r = _rooms[roomId];
        if (_seatOf[roomId][player] != 0) revert AlreadySeated(roomId, player);
        if (r.humanCount == SEATS) revert RoomFull(roomId);
        seat = r.humanCount;
        r.humanCount = seat + 1;
        r.players[seat] = player;
        _seatOf[roomId][player] = seat + 1;
        emit SeatTaken(roomId, seat, player);
    }

    /// @dev Moves the room to `stage` and starts that stage's module if one is registered.
    function _enterStage(uint256 roomId, uint8 stage) private {
        Room storage r = _rooms[roomId];
        r.stage = stage;
        address module = moduleOf[stage];
        if (module == address(0)) {
            r.stageStarted = false; // waits for startStage() once the module exists
            return;
        }
        r.stageStarted = true;
        emit StageStarted(roomId, stage, r.alive, r.botMask);
        IGameModule(module).onStageStart(roomId);
    }

    function _room(uint256 roomId) private view returns (Room storage r) {
        r = _rooms[roomId];
        if (r.host == address(0)) revert UnknownRoom(roomId);
    }

    function _onlyStageModule(uint256 roomId) private view returns (Room storage r) {
        r = _rooms[roomId];
        uint8 stage = r.stage;
        if (stage == STAGE_LOBBY || stage == STAGE_FINISHED || !r.stageStarted || msg.sender != moduleOf[stage]) {
            revert NotStageModule(msg.sender);
        }
    }
}
