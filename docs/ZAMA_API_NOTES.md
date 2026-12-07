# Zama API notes (verified 2026-11-26)

> **Status, 2026-12-06.** The API facts below still hold. The measurement sections are a dated log:
> Game 3 was Marbles Duel when they were taken and is now Cover Duel (D41), and all four contracts were
> redeployed on 2026-12-04 twice on 2026-12-06 (D51, D52) and on 2026-12-07 (D57). Current addresses are in `contracts/deployments/sepolia.json`; the current
> per-function gas and HCU table is in the root `README.md` and is printed by `npx hardhat test`.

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
- **The binding limit is sequential depth.** A single chain of dependent operations can be about **67 ops long at most** (5M depth). Every resolve must compute per seat, in parallel lanes, and must not build long running chains. (The old Game 1 collision accumulator is gone: picks are public since D34, see "Game 1 measurements" below.)
- An intermediate op costs only about **12k gas**. Persisting a handle (`allowThis` + `makePubliclyDecryptable` + storage) costs about **100k+ gas**. The earlier figure of about 150k per op from Sepolia samples was mostly these persistence costs. Minimise the number of stored and revealed handles.
- These are mock figures. Real Sepolia gas was measured later with `contracts/scripts/spike-sepolia.ts`: see "Sepolia measurements" below.

To measure HCU in mock mode, call `fhevm.computeTransactionHCU(receipt)`. It returns `{ globalHCU, maxHCUDepth, HCUDepthByHandle }`. This helper is in the plugin source, not the docs.

### Game 1 measurements (mock mode, 2026-11-26)

From `contracts/test/TrapdoorFloor.ts` (worst case seen per tx over several full games). **Mock-mode gas**: the spike ran about 2.4–2.7× higher on real Sepolia, so expect roughly 0.4–1.2M gas per tx there.

| Tx | FHE ops | Gas (mock) | HCU | Depth |
|---|---|---|---|---|
| `createPracticeRoom(1)` (includes round-1 open) | 5 | 438,144 | 136k | 88k |
| `pick()`, last human (resolve + queue reveal) | 2 | 295,387 | 56k | 32k |
| `advance()` after deadline (auto-pick + resolve) | 2 | 298,937 | 56k | 32k |
| `finalize()` → opens round 2 | 6 | 323,361 | 168k | 120k |
| `finalize()` → opens round 3+ | 4 | 296,960 | 112k | 88k |
| `finalize()` → opens + resolves a bots-only round | 6 | 433,354 | 168k | 120k |
| `finalize()` → game ends (report 4 to Tournament) | 0 | 139,934 | – | – |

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

### Game 2 and Game 3 measurements (mock mode, 2026-11-26)

From `contracts/test/HiddenPath.ts` and `contracts/test/MarblesDuel.ts` (worst case seen per tx), mock-mode gas. *The Game 3 rows describe Marbles Duel, which Cover Duel replaced on 2026-12-04; its test file is now `contracts/test/Tournament.CoverDuel.ts` and its current figures are in the root README.*

| Tx | FHE ops | Gas (mock) | HCU | Depth |
|---|---|---|---|---|
| `createPracticeRoom(2)`: path (26) + 3 bot memories | 29 | 832,009 | 3.70M | 1.84M |
| Game 2 `step()`, last human → resolve (1 human, 3 bots) | 37 | 815,006 | 2.95M | 0.91M |
| Game 2 `advance()` after deadline (random column + resolve) | 38 | 713,525 | 2.97M | 0.91M |
| Game 2 `scan()` | 2 | 233,870 | 149k | 149k |
| Game 2 `finalize()` → opens + resolves a bots-only round (4 bots) | 42 | 807,636 | 3.67M | 0.94M |
| Game 2 `finalize()` → game ends, path made public, Game 3 starts | 4 | 641,269 | 42k | 23k |
| **Game 1 final `finalize()` → Game 2 start + bots-only round 1** (all humans out) | 72 | 1,509,002 | 7.36M | 1.84M |
| Game 3 stage start (`createPracticeRoom(3)`): pouches, tie coin, coin queued | 4 | 504,419 | 42k | 23k |
| Game 3 resolve (`hide`/`guess`/`advance`/bot-vs-bot `finalize`) | 14–15 | 719,793 | 1.06M | 0.84M |
| Game 3 `finalize()` → champion → `TournamentFinished` | 0 | 129,222 | – | – |

- The path chain (`rem` + `add`/`max`/`min`/`sub` per row, 5 rows) is the deepest thing so far at 1.84M HCU depth, well under 5M.
- Mock debug decryption (bypasses the ACL) is `fhevm.debugger.decryptEuint(FhevmType.euint8, handle)`, not `fhevm.decryptEuint`.

## Tournament on Sepolia (2026-11-26)

*First deployment, since abandoned. The addresses in this section are not the live ones.*

Deployed with `npm run deploy:sepolia` (`contracts/scripts/deploy-sepolia.ts`) and exercised with `npm run smoke:sepolia` (`contracts/scripts/smoke-sepolia.ts`), both in `contracts/`. The record is `contracts/deployments/sepolia.json`. `npm run export:abi` copies it to `app/src/chain/deployments.json` and regenerates `app/src/chain/abi.ts` (`tournamentAbi`, `trapdoorFloorAbi`, `hiddenPathAbi`, `marblesDuelAbi`, all `as const`; the game ABIs include the inherited RevealQueue items).

| Contract | Address | Deploy block | Round seconds |
|---|---|---|---|
| Tournament | `0xf1B038f38930596644a165d7ed5Fb81EddC09d6f` | 12219371 | – |
| TrapdoorFloor (stage 1) | `0x9c027B5C63269e7f90dFd28f6115A707aDecBbAb` | 12219372 | 75 |
| HiddenPath (stage 2) | `0x182D91bD7DE4b6E28E80E4c5e9b1a4E07A08E013` | 12219373 | 75 |
| MarblesDuel (stage 3) | `0x135148f5Da934Ac14d3262935eaEDE2AA3198Eb2` | 12219374 | 60 |

The deployer `0xFf7dC74Dbbb770Dc55186f4803c57989CF2484c8` is the Tournament admin. `setModule(1/2/3)` was called and checked.

### What ran on Sepolia

- **Game 1, a full practice game (room 1).** Round 1: nobody fell. Round 2: seats 1 and 7 fell. Round 3: seats 2, 3, 5 and 6 fell, leaving 2 survivors (the deployer and seat 4). The wheel spun twice and picked seats 5 and 3. The final `finalize` reported seats 0, 3, 4 and 5 to the Tournament and started Game 2 in the same tx.
  - The deployer never fell, so the "bots-only round resolves inside finalize" path was **not** exercised on Sepolia.
  - Room 1 is now left in Game 2, waiting for the deployer's step.
- **Game 3, coin plus one round (room 2).** Coin reveal → `finalize` → round 1 (a bot hid, the deployer guessed) → encrypted `guess` → resolve → reveal → `finalize` → round 2 opened. A user decryption of the deployer's own pouch returned 4, which is consistent with the reveal: the guess was wrong and the bot had hidden 6.
- **Game 2, one round (room 3).** `createPracticeRoom(2)` (path drawn) → encrypted `step(3)` → resolve → reveal → `finalize`. Seats 0, 1 and 3 advanced, and round 2 opened.
- **Not run on Sepolia:** `advance()` (a missed deadline), `scan()`, the Game 2 and Game 3 endings, `TournamentFinished`, and multiplayer rooms.

### Measured (real Sepolia vs mock)

| Tx | Sepolia gas | Mock gas | × | send→mined | mined→decrypt ready (tries) | finalize (send→mined) | finalize gas |
|---|---|---|---|---|---|---|---|
| G1 `createPracticeRoom(1)` | 1,266,677 | 438,144 | 2.9 | 4.5s | – | – | – |
| G1 r1 `pick` (resolve + queue) | 1,057,186 | 295,387 | 3.6 | 10.6s | 5.5s (2) | 6.0s | 769,001 (opens r2; mock 323,361) |
| G1 r2 `pick` | 655,506 | 295,387 | 2.2 | 10.4s | 3.1s (1) | 9.1s | 745,590 (opens r3; mock 296,960) |
| G1 r3 `pick` | 655,340 | 295,387 | 2.2 | 9.4s | 3.5s (1) | 9.3s | 2,597,853 (wheel + GameOver + Game 2 start) |
| G3 `createPracticeRoom(3)` (coin queued) | 2,059,792 | 504,419 | 4.1 | 10.1s | 3.4s (1) | 8.2s | 511,993 (coin → round 1) |
| G3 `guess` (encrypted ebool) → resolve | 2,063,940 | 719,793 | 2.9 | 3.4s | 3.1s (1) | 8.9s | 419,342 (→ round 2) |
| G2 `createPracticeRoom(2)` (path) | 2,632,757 | 832,009 | 3.2 | 18.0s | – | – | – |
| G2 `step` (encrypted euint8) → resolve | 2,111,635 | 815,006 | 2.6 | 4.1s | 5.1s (1) | 7.0s | 529,167 (→ round 2) |

Deploy gas:

| Contract | Sepolia gas | Mock gas |
|---|---|---|
| Tournament | 7,504,369 | 1,072,611 |
| TrapdoorFloor | 17,303,998 | 2,470,116 |
| HiddenPath | 21,251,365 | 3,022,843 |
| MarblesDuel | 19,282,303 | 2,748,441 |
| `setModule` | 127,822 | 45,802 |

- **Latency:**
  - The relayer was much faster than in the spike. Decryption was usually ready on the first try, 3–5.5s after the receipt.
  - Median full reveal step (move tx mined + decrypt + finalize mined): about **20s**.
  - A full Game 1 round, from pick sent to the next round open, took about 24s.
  - `fhevm.initializeCLIApi()` took 9.1s, including key download. Each `encrypt()` in Node took about 6.6s (the relayer builds the input proof). One user decryption took 3.3s.
- **Gas vs mock:**
  - Sepolia charges 2.2–4.1× the mock gas for game txs, about 7× for deploys, and 2.8× for `setModule`, which does no FHE.
  - So the gap seems to come from Sepolia's gas pricing of state writes (new storage slots and code deposit), not from FHE. Txs that write many new slots, such as room creation or the first pick that fills RevealQueue storage, cost the most.
  - Projection: the worst game tx should be about 3× its mock gas. For example, the Game 1 final finalize with a bots-only Game 2 round 1 is 1.51M mock, so about 4.5M on Sepolia.
- **No per-tx gas cap was enforced:** the HiddenPath deploy ran with a 25.7M gas limit (21.25M used) and was mined. Do not rely on that; on a network that enforces EIP-7825 (16.78M), these deploys would have to be split up or slimmed down.
- **Cost:**
  - The effective gas price was 1,000,018 wei: a base fee of ~17 wei plus our 1e6 wei priority floor, which got every tx into the next block or the one after.
  - Total: 0.0000657 ETH for the deploy and 0.0000181 ETH for the smoke run.

### Node recipes that worked (Hardhat plugin 0.4.2 → `@zama-fhe/relayer-sdk` 0.4.1 node build)

Public decrypt + finalize. Take the handles from the receipt's `RevealQueued` event, not from a view that might be stale:

```ts
await fhevm.initializeCLIApi(); // once
const q = rc.logs.map((l) => { try { return mod.interface.parseLog(l); } catch { return null; } })
  .find((e) => e?.name === "RevealQueued" && e.args[0] === roomId)!;
const nonce = q.args[1] as bigint;
const handles = [...(q.args[2] as string[])];
const res = await fhevm.publicDecrypt(handles); // retry with backoff from 2s while "not allowed for public decryption"
await mod.finalize(roomId, nonce, res.abiEncodedClearValues, res.decryptionProof, await fees());
```

- `res.clearValues[handle]` is a `bigint` for euint values and a `boolean` for ebool.
- `abiEncodedClearValues` is plain `abi.encode` of the values in handle order, one 32-byte word each. That is why the contracts' `abi.decode(..., (uint32, uint32))` (Game 1), `(uint32)` (Game 2), `(bool)` and `(bool, bool)` (Game 3) work unchanged against the real KMS output.

Encrypted input. The `userAddress` must be the tx sender, and the contract must be the game module, because the module is what calls `FHE.fromExternal`:

```ts
const enc = await fhevm.createEncryptedInput(moduleAddress, signer.address).add8(column).encrypt(); // or .addBool(odd)
await hiddenPath.step(roomId, enc.handles[0], enc.inputProof, await fees());
```

User decryption: `fhevm.userDecryptEuint(FhevmType.euint8, handle, moduleAddress, signer)`.

### Gotchas

- `@zama-fhe/relayer-sdk` is marked deprecated but still worked against `relayer.testnet.zama.org` today. These recipes did **not** test the app's `@zama-fhe/sdk` 3.8.0. Its calls (`sdk.encrypt`, `sdk.decryption.decryptPublicValues`) should behave the same way but are unverified on Sepolia.
- The public RPC is load-balanced. After a receipt, read state with `{ blockTag: receipt.blockNumber }` and retry until it answers, so you never act on a stale phase.
- Room 1 shows that a Game 1 `finalize` can carry the whole Game 2 start (2.6M gas here). Whoever submits the final finalize pays for it.
