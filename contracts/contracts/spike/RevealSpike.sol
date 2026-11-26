// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {FHE, ebool, euint8, euint32} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";

/// @title RevealSpike
/// @notice Throwaway contract to measure Sepolia latency and gas for the
///         "compute -> public decrypt -> finalize" reveal flow and for FHE op chains.
///         Not part of the game. Anyone can call every function.
contract RevealSpike is ZamaEthereumConfig {
    uint256 public constant PICKS = 8;

    /// @notice Nonce of the most recent roll (0 = nothing rolled yet).
    uint256 public nonce;
    /// @notice True once the most recent roll has been finalized.
    bool public finalized;

    euint8[8] private _picks;
    euint32 private _priority;
    bytes32[] private _pendingHandles;

    /// @notice Last revealed cleartexts.
    uint8[8] private _revealedPicks;
    uint32 public revealedPriority;

    /// @notice Result handle of the last stress() call.
    euint32 private _stressResult;
    euint32[8] private _wideResults;

    event RevealQueued(uint256 indexed nonce, bytes32[] handles);
    event Revealed(uint256 indexed nonce, uint256[] values);
    event Stressed(uint8 n, bytes32 result);

    error NothingPending();
    error WrongNonce(uint256 expected, uint256 got);
    error AlreadyFinalized(uint256 nonce);

    /// @notice Draws 8 x randEuint8(32) and 1 x randEuint32 and queues them for public decryption.
    function roll() external {
        delete _pendingHandles;

        for (uint256 i = 0; i < PICKS; i++) {
            euint8 p = FHE.randEuint8(32);
            FHE.allowThis(p);
            FHE.makePubliclyDecryptable(p);
            _picks[i] = p;
            _pendingHandles.push(FHE.toBytes32(p));
        }

        euint32 prio = FHE.randEuint32();
        FHE.allowThis(prio);
        FHE.makePubliclyDecryptable(prio);
        _priority = prio;
        _pendingHandles.push(FHE.toBytes32(prio));

        nonce += 1;
        finalized = false;

        emit RevealQueued(nonce, _pendingHandles);
    }

    /// @notice Verifies the KMS proof for the pending handles and stores the cleartexts.
    /// @param rollNonce Must equal the current `nonce` (replay guard).
    /// @param abiEncodedCleartexts ABI encoding of (uint8 x 8, uint32), in handle order.
    /// @param proof KMS decryption proof returned by the relayer / plugin.
    function finalize(uint256 rollNonce, bytes calldata abiEncodedCleartexts, bytes calldata proof) external {
        if (nonce == 0) revert NothingPending();
        if (rollNonce != nonce) revert WrongNonce(nonce, rollNonce);
        if (finalized) revert AlreadyFinalized(rollNonce);

        // Reverts (InvalidKMSSignatures) if the proof does not match handles + cleartexts.
        FHE.checkSignatures(_pendingHandles, abiEncodedCleartexts, proof);

        (uint8[8] memory picks, uint32 prio) = abi.decode(abiEncodedCleartexts, (uint8[8], uint32));

        finalized = true;
        _revealedPicks = picks;
        revealedPriority = prio;

        uint256[] memory values = new uint256[](PICKS + 1);
        for (uint256 i = 0; i < PICKS; i++) {
            values[i] = picks[i];
        }
        values[PICKS] = prio;

        emit Revealed(rollNonce, values);
    }

    /// @notice Runs a dependent chain of `n` Game-1-style FHE ops (plus 2 setup draws).
    /// @dev Op cycle: shl(euint32, euint8) -> and -> or -> ne -> select.
    ///      Every op depends on the previous one, so HCU depth grows linearly: n > ~67 reverts with
    ///      HCUTransactionDepthLimitExceeded (5M depth limit). Use stressWide() for larger n.
    function stress(uint8 n) external {
        euint8 shift = FHE.randEuint8(32); // setup op 1
        euint32 mask = FHE.randEuint32(); // setup op 2
        euint32 acc = mask;
        ebool flag;

        for (uint256 i = 0; i < n; i++) {
            uint256 k = i % 5;
            if (k == 0) {
                acc = FHE.shl(acc, shift);
            } else if (k == 1) {
                acc = FHE.and(acc, mask);
            } else if (k == 2) {
                acc = FHE.or(acc, mask);
            } else if (k == 3) {
                flag = FHE.ne(acc, mask);
            } else {
                acc = FHE.select(flag, acc, mask);
            }
        }

        FHE.allowThis(acc);
        _stressResult = acc;
        emit Stressed(n, FHE.toBytes32(acc));
    }

    /// @notice Same op mix as stress(), but spread over 8 independent lanes (one per seat, like Game 1),
    ///         so the sequential HCU depth is ~n/8 ops instead of n. Lets us measure gas for n = 80..100
    ///         without hitting the 5M HCU depth limit that a fully dependent chain hits around ~65 ops.
    function stressWide(uint8 n) external {
        euint8 shift = FHE.randEuint8(32); // setup op 1
        euint32 mask = FHE.randEuint32(); // setup op 2
        euint32[8] memory acc;
        ebool[8] memory flag;
        for (uint256 j = 0; j < 8; j++) {
            acc[j] = mask;
        }

        for (uint256 i = 0; i < n; i++) {
            uint256 lane = i % 8;
            uint256 k = (i / 8) % 5;
            if (k == 0) {
                acc[lane] = FHE.shl(acc[lane], shift);
            } else if (k == 1) {
                acc[lane] = FHE.and(acc[lane], mask);
            } else if (k == 2) {
                acc[lane] = FHE.or(acc[lane], mask);
            } else if (k == 3) {
                flag[lane] = FHE.ne(acc[lane], mask);
            } else {
                acc[lane] = FHE.select(flag[lane], acc[lane], mask);
            }
        }

        for (uint256 j = 0; j < 8; j++) {
            FHE.allowThis(acc[j]);
            _wideResults[j] = acc[j];
        }
        emit Stressed(n, FHE.toBytes32(acc[0]));
    }

    function getPendingHandles() external view returns (bytes32[] memory) {
        return _pendingHandles;
    }

    function getRevealedPicks() external view returns (uint8[8] memory) {
        return _revealedPicks;
    }

    function getStressResult() external view returns (euint32) {
        return _stressResult;
    }
}
