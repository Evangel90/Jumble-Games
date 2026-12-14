// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {ITournament} from "../interfaces/IJumble.sol";

/// @title JumbleCup: the champion's secret prize
/// @notice An OpenZeppelin ERC7984 confidential token. When a tournament ends, its champion claims a
///         cup: a random prize of 100 to 1123 CUP drawn with Zama's encrypted randomness. The amount
///         is never public. Only the champion can decrypt their balance, and cups move with ERC7984
///         confidential transfers.
/// @dev Reads the deployed Tournament and needs nothing from it: no admin, no owner, no change to the
///      game contracts. A room pays out once. Practice rooms count too, so a solo run against bots
///      can earn a cup.
contract JumbleCup is ZamaEthereumConfig, ERC7984 {
    uint8 private constant STAGE_FINISHED = 4;
    uint64 private constant BASE_PRIZE = 100;
    uint64 private constant BONUS_RANGE = 1024; // power of two, as FHE.randEuint64 requires

    ITournament public immutable tournament;

    /// @notice Room ids whose cup was claimed.
    mapping(uint256 roomId => bool) public claimed;

    /// @notice A cup was claimed. `amount` is an encrypted handle that only the champion can decrypt.
    event CupClaimed(uint256 indexed roomId, address indexed champion, euint64 amount);

    error NotFinished(uint256 roomId);
    error NotChampion(uint256 roomId, address caller);
    error AlreadyClaimed(uint256 roomId);

    constructor(ITournament tournament_) ERC7984("Jumble Cup", "CUP", "https://jumble-games.vercel.app") {
        tournament = tournament_;
    }

    /// @notice Cups are whole: a prize of 734 reads as 734 CUP.
    function decimals() public pure override returns (uint8) {
        return 0;
    }

    /// @notice The champion of finished room `roomId` mints their secret cup.
    function claimCup(uint256 roomId) external returns (euint64 amount) {
        if (claimed[roomId]) revert AlreadyClaimed(roomId);
        if (tournament.stageOf(roomId) != STAGE_FINISHED) revert NotFinished(roomId);
        (bool isSeat, uint8 seat) = tournament.seatOf(roomId, msg.sender);
        if (!isSeat || (tournament.aliveOf(roomId) >> seat) & 1 == 0) revert NotChampion(roomId, msg.sender);
        claimed[roomId] = true;

        euint64 prize = FHE.add(FHE.randEuint64(BONUS_RANGE), BASE_PRIZE);
        amount = _mint(msg.sender, prize);
        FHE.allow(amount, msg.sender);
        emit CupClaimed(roomId, msg.sender, amount);
    }

    /// @notice Whether `player` can claim room `roomId`'s cup now.
    function canClaim(uint256 roomId, address player) external view returns (bool) {
        if (claimed[roomId] || tournament.stageOf(roomId) != STAGE_FINISHED) return false;
        (bool isSeat, uint8 seat) = tournament.seatOf(roomId, player);
        return isSeat && (tournament.aliveOf(roomId) >> seat) & 1 == 1;
    }
}
