# Zama API notes (verified 2026-11-26)

Checked against docs.zama.org, the zama-ai GitHub repos, npm, and live reads of the Sepolia contracts. These notes replace anything the original brief said about APIs. Re-check before upgrading any package.

## Network

- The live protocol is FHEVM v0.13 on both Sepolia and mainnet. The deployed host contracts match fhevm v0.14.x.
- Sepolia block time is about 12 s.
- Gas price on 2026-11-26 was 15 wei, which is effectively free. It can spike.

## Versions we will use

| Layer | Package | Version | Why |
|---|---|---|---|
| Solidity library | `@fhevm/solidity` | 0.11.1 | Matches the Hardhat template's stable plugin and OpenZeppelin confidential contracts 0.5.3. It uses the same Sepolia addresses as 0.13.4. **Verify against live Sepolia on day 1.** |
| Hardhat plugin | `@fhevm/hardhat-plugin` | 0.4.2 | The stable release. Version 0.13.0-1 is an alpha. |
| Frontend SDK | `@zama-fhe/sdk` + `@zama-fhe/react-sdk` | 3.8.0 | `@zama-fhe/relayer-sdk` is **deprecated** and has been unsupported since 2026-11-06. |
| Confidential token (stretch) | `@openzeppelin/confidential-contracts` | 0.5.3 | Pins `@fhevm/solidity` to exactly 0.11.1. |
| Node.js | | 22 LTS | Hardhat supports Node 20, 22 and 24; Node 26 is untested. Pinned in `.nvmrc`. |

## Solidity

- Imports: `import {FHE, euint8, euint32, ebool, externalEuint8} from "@fhevm/solidity/lib/FHE.sol";`
- Config: inherit `ZamaEthereumConfig` from `@fhevm/solidity/config/ZamaConfig.sol`. **`SepoliaConfig` no longer exists.**
- Shifts:
  - `FHE.shl` and `FHE.shr` take a `euint8` (or `uint8`) shift amount.
  - The shift is applied modulo the bit width.
  - To build a one-hot mask, use `FHE.shl(FHE.asEuint32(1), pick)`.
- `div` and `rem` accept only a **plaintext** divisor.
- Arithmetic wraps on overflow with no error, so clamp explicitly with `min`/`max`/`select`.
- Since v0.13: `FHE.sum(euint[])` and `FHE.isIn(v, set[])`. Neither exists in 0.11.1.

### Randomness

- Functions: `FHE.randEbool()`, `FHE.randEuint8()`, `FHE.randEuint32()`, and bounded versions such as `FHE.randEuint8(32)`, which returns a value in [0, 32).
- **The bound must be a power of two**, or the call reverts with `NotPowerOfTwo`.
- Randomness only works inside a transaction, never in a `view` call or `eth_call`.
- How it is generated:
  - The seed is `keccak(counter, ACL, chainid, blockhash(n-1), timestamp)`. It is public.
  - The coprocessor turns the seed into an encrypted pseudo-random value. Nobody sees the cleartext unless the threshold KMS colludes.
- **It is not a VRF. Players cannot verify a draw.**
  - What players *can* verify: every hidden value was fixed on-chain before anyone moved and never changed afterwards, using the end-of-tournament public decryption with KMS proofs.
  - The README must say this honestly.

### Public decryption: two transactions

1. In the compute transaction, call `FHE.makePubliclyDecryptable(h)` on each result handle.
2. In the browser, `sdk.decryption.decryptPublicValues([h1, h2, ...])` returns `{ clearValues, abiEncodedClearValues, decryptionProof }`. No signer is needed.
3. In the finalize transaction, call `FHE.checkSignatures(bytes32[] handles, bytes abiEncodedCleartexts, bytes proof)`. It reverts if the proof is invalid.

Rules for this flow:

- **The proof is bound to the order of the handles.**
- **We must add our own replay guard**, such as a round nonce. Anyone can submit the finalize transaction.
- One request is limited to **2048 bits**, so the end-of-tournament replay must be split into chunks.
- The old oracle (`FHE.requestDecryption` with a callback) was removed in v0.9.
- `FHE.isPublicDecryptionResultValid(...)` is a view version of the check.

### Encrypted inputs and ACL

- Inputs arrive as `externalEuint8 x, bytes calldata proof` and are converted with `FHE.fromExternal(x, proof)`.
- **A proof is bound to (the contract that calls `fromExternal`, that contract's `msg.sender`, the chain ID).** The burner wallet that sends the move must therefore be the `userAddress` used when encrypting.
- A proof holds 1 to 255 values and at most 2048 bits.
- ACL functions:
  - `FHE.allowThis(h)` lets the contract keep using a stored handle. Every stored handle needs it.
  - `FHE.allow(h, addr)` grants permanent access to an address.
  - `FHE.allowTransient(h, addr)` grants access for one transaction only.
- Contract-to-contract calls: the caller runs `allowTransient(h, callee)` first, and the callee checks `FHE.isSenderAllowed(h)`.
- User decryption needs a **persistent** allow for both the user and the contract.

## Limits and costs

Limits, read from the live Sepolia HCULimit contract:

| Limit | Value |
|---|---|
| HCU per transaction | 20,000,000 |
| HCU sequential depth per transaction | 5,000,000 |
| HCU per block | effectively unlimited (2^48 − 1) |
| Computation allowlist | exists but switched off; it could be switched on |

**Gas is the real ceiling, not HCU:**

- Sampled Sepolia transactions use about **150k gas per FHE operation**, including ACL writes.
- Ethereum caps a transaction at about **16.7M gas** (EIP-7825).
- That leaves room for about **100 FHE operations per transaction**.

HCU cost per operation (scalar operand / encrypted operand):

| op | euint8 | euint16 | euint32 |
|---|---|---|---|
| eq / ne | 55k / 55k | 55k / 83k | 82k / 86k |
| shr / shl | 32k / 91k | 32k / 123k | 32k / 163k |
| and | 31k | 31k | 32k |
| or | 30k | 31k | 32k |
| select | 55k | 55k | 55k |
| rand | 23k | 23k | 24k |

**Measured in mock mode on 2026-11-26** (`contracts/test/RevealSpike.ts`):

| Function | FHE ops | Gas (mock) | HCU | Depth |
|---|---|---|---|---|
| `roll()`: 9 random values, all persisted and marked publicly decryptable | 9 | 1,049,956 | 208k | 24k |
| `finalize()`: `checkSignatures` | 0 | 203,000 | – | – |
| `stress(40)`: one dependent chain | 42 | 643,851 | 2.98M | 2.95M |
| `stress(80)`: one dependent chain | – | **reverts with `HCUTransactionDepthLimitExceeded`** | | |
| `stressWide(100)`: 8 parallel lanes | 102 | 1,614,390 | 7.58M | 0.98M |

What this means for the game contracts:
- **The binding limit is sequential depth.** A single chain of dependent operations can be about **67 ops long at most** (5M depth). Every resolve must compute per seat, in parallel lanes, and must not build long running chains. In Game 1, the `seen`/`dup` collision accumulator is sequential across seats. Keep it to 8 steps, or replace it with pairwise `eq`.
- An intermediate op costs only about **12k gas**. Persisting a handle (`allowThis` + `makePubliclyDecryptable` + storage) costs about **100k+ gas**. The earlier figure of about 150k per op from Sepolia samples was mostly these persistence costs. Minimise the number of stored and revealed handles.
- These are mock figures. **Real Sepolia gas is still to be measured** with `contracts/scripts/spike-sepolia.ts`.

To measure HCU in mock mode, call `fhevm.computeTransactionHCU(receipt)`. It returns `{ globalHCU, maxHCUDepth, HCUDepthByHandle }`. This helper is in the plugin source, not the docs.

## Frontend (`@zama-fhe/sdk` 3.8.0)

- Setup: `createConfig({ chains: [sepolia], wagmiConfig, relayers: { [sepolia.id]: web() } })`. `sepolia` comes from `@zama-fhe/sdk/chains` and `web` from `@zama-fhe/sdk/web`.
- The Sepolia relayer is `https://relayer.testnet.zama.org`. **It needs no API key.** It throttles with HTTP 429, so back off and retry.
- **The first use downloads an FHE public key of about 50 MB.** We start that download during the intro and lobby.
- COOP/COEP headers are optional; they only enable multi-threaded encryption.
  - If we enable them, every 3D asset must be served from our own origin.
- In Vite dev mode, the encryption worker needs `web({ offloadWorker: "/encrypt.worker.js" })`, with the worker file copied into `public/`.
- CSP needs `wasm-unsafe-eval`, `worker-src 'self' blob:`, and the relayer URL in `connect-src`.
- Encrypting: `sdk.encrypt({ values: [{ value, type: "euint8" }], contractAddress, userAddress })` returns `{ encryptedValues, inputProof }`.
- User decryption:
  - `sdk.decryption.decryptValues([{ encryptedValue, contractAddress }])`.
  - An EIP-712 permit covers up to 10 contracts and lasts 30 days.
  - **A local burner key can sign the permit silently.**
- Public decryption: `sdk.decryption.decryptPublicValues(handles)`.
- Errors: retry while `isRetryable(err)` is true. `NotEntitledError` means the ACL grant is missing; do not retry it.
- Wait for the transaction receipt before reading a new handle. Reading earlier can return a stale zero handle.
- Latency: there is no official figure. Expect roughly 10 s or more per decryption, on top of 12 s blocks. **We measure this on day 1.**

## Mock-mode testing (Hardhat)

- Encrypt: `fhevm.createEncryptedInput(contract, user).add8(v).encrypt()` returns `{ handles, inputProof }`.
- User decrypt: `fhevm.userDecryptEuint(FhevmType.euint8, handle, contract, signer)`.
- Public decrypt: `fhevm.publicDecrypt([handles])` returns `{ clearValues, abiEncodedClearValues, decryptionProof }`.
- Randomness works in mock mode but uses JavaScript randomness, not the on-chain seed.
- To move time forward, use `time.increase(...)` from `@nomicfoundation/hardhat-network-helpers`.

## Sepolia measurements (real network, 2026-11-26)

Run with `npm run spike:sepolia` in `contracts/`. Contract: `RevealSpike` at `0xEE27cA93d70f5170959F1C6CE65B13126F93983A`. Each round is roll (8 × `randEuint8` + 1 × `randEuint32`, then `makePubliclyDecryptable`), followed by a relayer `publicDecrypt`, followed by `finalize` (`checkSignatures`).

| round | send→mined | mined→decrypt ready (tries) | finalize | total | roll gas | finalize gas |
|---|---|---|---|---|---|---|
| 1 (cold) | 22.0s | 15.1s (3) | 9.4s | 47.9s | 4,465,265 | 734,142 |
| 2 | 9.9s | 9.7s (2) | 13.2s | 35.1s | 2,496,581 | 538,302 |
| 3 | 10.6s | 9.8s (2) | 13.8s | 36.6s | 2,496,581 | 538,326 |

**Medians:** mined in 10.6s; decrypt ready 9.8s after mining; finalize 13.2s; full reveal cycle **36.6s**.

- The relayer first answers "not allowed for public decryption" until the coprocessor has processed the transaction. Poll with backoff starting at 2s; it is usually ready on the second try (about 10s).
- Stress results:
  - `stress(40)`: 1.09M gas, HCU 2.98M.
  - `stressWide(80)`: 2.68M gas, HCU 5.90M.
  - `stressWide(100)`: 2.45M gas, HCU 7.58M.
- **`stress(80)` reverts with `HCUTransactionDepthLimitExceeded()` on Sepolia as well.** This confirms the mock result: the depth limit, not total HCU, is what binds. Game resolution must use wide, shallow lanes.
- **Gas pricing:**
  - Hardhat's automatic fee falls back to about 1 gwei. Today's Sepolia base fee is about 15 wei, so pass explicit EIP-1559 fees (`fees()` in the spike script). The relayer/gas-drip must do the same.
  - The RevealSpike deploy used 9.7M gas.
  - At current prices the whole run cost a negligible amount of ETH.

**Design consequence:** one chain step of a round (moves in, resolve, decrypt, finalize) takes about 35–45s of wall time. That is the length of the "tension" animation per reveal.
