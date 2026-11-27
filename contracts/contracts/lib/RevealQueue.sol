// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE} from "@fhevm/solidity/lib/FHE.sol";
import {Impl} from "@fhevm/solidity/lib/Impl.sol";

/// @title RevealQueue
/// @notice Shared two-transaction public-decryption helper for game modules.
///         1. A compute tx ends with `_queueReveal(room, handles)`: the handles are marked publicly
///            decryptable, stored in order with a fresh per-room nonce, and `RevealQueued` is emitted.
///         2. Off-chain, any browser runs `publicDecrypt(handles)` against the relayer / KMS.
///         3. Anyone calls `finalize(room, nonce, abiEncodedCleartexts, proof)`. The nonce is the replay
///            guard (each nonce finalizes once), `FHE.checkSignatures` binds the cleartexts to the stored
///            handles, then the module's `_onRevealed` applies them.
/// @dev The inheriting contract must also inherit a Zama config (e.g. ZamaEthereumConfig).
///      Handles must already be allowed to this contract (FHE.allowThis) when queued.
abstract contract RevealQueue {
    struct PendingReveal {
        uint64 nonce; // last queued nonce for the room (0 = never)
        bool open; // true while `nonce` waits for finalize
        bytes32[] handles;
    }

    mapping(uint256 roomId => PendingReveal) private _reveals;

    event RevealQueued(uint256 indexed roomId, uint256 indexed nonce, bytes32[] handles);
    event RevealFinalized(uint256 indexed roomId, uint256 indexed nonce);

    error NothingPending(uint256 roomId);
    error AlreadyFinalized(uint256 roomId, uint256 nonce);
    error UnknownNonce(uint256 roomId, uint256 expected, uint256 got);
    error RevealStillPending(uint256 roomId, uint256 nonce);

    /// @notice Verifies the KMS proof for the room's pending reveal and applies the cleartexts.
    ///         Duplicate submissions (several browsers racing) revert cheaply with `AlreadyFinalized`.
    function finalize(
        uint256 roomId,
        uint256 nonce,
        bytes calldata abiEncodedCleartexts,
        bytes calldata decryptionProof
    ) external {
        PendingReveal storage p = _reveals[roomId];
        if (p.nonce == 0) revert NothingPending(roomId);
        if (nonce > p.nonce || nonce == 0) revert UnknownNonce(roomId, p.nonce, nonce);
        if (nonce < p.nonce || !p.open) revert AlreadyFinalized(roomId, nonce);

        p.open = false;
        // Reverts with InvalidKMSSignatures unless the proof matches these handles + cleartexts, in order.
        FHE.checkSignatures(p.handles, abiEncodedCleartexts, decryptionProof);

        emit RevealFinalized(roomId, nonce);
        _onRevealed(roomId, nonce, abiEncodedCleartexts);
    }

    /// @notice The room's latest reveal: its nonce, whether it still waits for finalize, and its handles.
    function pendingReveal(uint256 roomId) external view returns (uint256 nonce, bool open, bytes32[] memory handles) {
        PendingReveal storage p = _reveals[roomId];
        return (p.nonce, p.open, p.handles);
    }

    /// @dev Marks `handles` publicly decryptable and queues them under a new nonce. One open reveal per room.
    function _queueReveal(uint256 roomId, bytes32[] memory handles) internal returns (uint256 nonce) {
        PendingReveal storage p = _reveals[roomId];
        if (p.open) revert RevealStillPending(roomId, p.nonce);
        for (uint256 i = 0; i < handles.length; i++) {
            Impl.makePubliclyDecryptable(handles[i]);
        }
        nonce = p.nonce + 1;
        p.nonce = uint64(nonce);
        p.open = true;
        p.handles = handles;
        emit RevealQueued(roomId, nonce, handles);
    }

    /// @dev Called by `finalize` after the proof is verified. Cleartexts are ABI-encoded in handle order.
    function _onRevealed(uint256 roomId, uint256 nonce, bytes calldata abiEncodedCleartexts) internal virtual;
}
