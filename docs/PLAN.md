# Jumble Games: build plan

- **Competition:** Zama Developer Program Mainnet Season 5, Confidential Gaming bounty.
- **Deadline:** 2026-12-14, 23:59 AoE. **We submit on 2026-12-13.**

Related documents:
- `DECISIONS.md`: every change made to the original brief.
- `docs/ZAMA_API_NOTES.md`: verified API facts.
- `docs/3D_EXPERIENCE.md`: world, staging and 3D milestones.

## 1. Repo layout

```
contracts/                 Hardhat project created from zama-ai/fhevm-hardhat-template
  contracts/
    Tournament.sol         rooms, seats, humans vs bots, deadlines, moving between stages
    lib/RevealQueue.sol    shared two-transaction public-decryption helper (replay-guarded)
    games/TrapdoorFloor.sol
    games/HiddenPath.sol
    games/CoverDuel.sol
    spike/RevealSpike.sol  day-1 measurement contract (not part of the game)
  test/                    mock-mode tests, one file per game plus the tournament flow
  scripts/                 Sepolia deploy, smoke test, ABI export
app/                       Vite + React + TypeScript
  src/chain/               game wallet (session key), zama sdk, event poller, per-game chain drivers
  src/stage/               the Dome, the three sets, shared broadcast camera, HUD, end credits
  src/audio/               procedural score, commentary
  src/front/, src/lobby/   title screen, how to play, online lobby
  src/scene/characters/    cast loading and animation retargeting
docs/
DECISIONS.md
README.md                  judge-facing: tables, fairness, HCU per function, how to play
```

## 2. Contract architecture

### Who calls what

- **Players call the game contracts directly.** An encrypted input's proof is bound to the contract that calls `FHE.fromExternal` and to that contract's `msg.sender`. If moves went through `Tournament`, every proof would have to be built for the router. Calling the game contract directly keeps it simple.
- **Tournament holds the bookkeeping.** `Tournament` stores rooms, seats (the burner address and the MetaMask owner, or a bot), the current stage, phase deadlines, and which seats are still alive.
- **Game modules ask Tournament for seat facts.** They use view calls such as "is this sender seat k in room r, and alive?", then report the seats that advance through `Tournament.reportAdvance(room, seats)`. Only registered modules may call that.
- **One deployment hosts many rooms at once** (`roomId`). A practice room starts directly at stage 1, 2 or 3, filled with bots.

### The shared reveal helper (`RevealQueue`)

1. **Compute transaction.** It ends by calling `_queueReveal(room, handles[])`. That stores the ordered handles and a nonce, calls `FHE.makePubliclyDecryptable` on each handle, and emits `RevealQueued(room, nonce, handles)`.
2. **Off-chain.** Any browser runs `decryptPublicValues(handles)`.
3. **Finalize transaction.** `finalize(room, nonce, abiCleartexts, proof)` does the following:
   - checks the nonce, which guards against replays;
   - checks `FHE.checkSignatures(handles, abiCleartexts, proof)`;
   - decodes the values and calls the game's `_onRevealed`.

Duplicate finalize submissions from several browsers fail cheaply, because the nonce is already used.

### Seat model

Every seat has an encrypted move slot each round.
- **A human** fills it with `submit(room, extMove, proof)`.
- **A bot** has its slot filled during resolve from `FHE.randEuintX`.
- **The last human to submit triggers resolve in the same transaction.**
- **After the deadline, anyone can call `advance(room)`.** It fills a random move for every human who missed the deadline and runs resolve.

The resolve logic never checks whether a seat is a human or a bot. Nobody is ever granted access to bot state or floor/path state.

### Game 1 operation budget (built: `games/TrapdoorFloor.sol`, D25–D34)

Picks are public (D34), so Game 1 is the exception to the seat model above: a human `pick(room, tile)` is a plain tx, bot tiles come from public randomness at round open, and the only encrypted state is the floor. One round is 2 txs: the last pick (or `advance` after the deadline) resolves; `finalize` applies the verdict and opens the next round in the same tx.

| Step (tx) | FHE ops |
|---|---|
| Round open (in `onStageStart` / `finalize`): fresh traps = AND of 3 `randEuint32` (rounds 1–2) or 2 (round 3+), OR into the floor | 5 (round 1), 6 (round 2), 4 (round 3+) |
| Resolve (last `pick` / `advance`): `verdict = floor AND occupiedTiles` (scalar) + 1 `randEuint32` for the wheel; both queued in one reveal | 2 |
| Finalize: `checkSignatures`, fell_i = verdict bit at tile_i, holes, wheel (all plaintext) | 0 |

- **Worst tx: 6 ops, dependency depth 4** (a bots-only round, opened and resolved inside `finalize`). Far under the ~80-op / ~60-depth limits, so no split is needed.
- **One reveal per round:** 2 × `uint32` (traps under occupied tiles, wheel random). The verdict word only exposes floor bits where someone stood, which the fell/survived results reveal anyway.
- Measured gas and HCU: `docs/ZAMA_API_NOTES.md`, "Game 1 measurements".

### Game 2 and Game 3

- **Game 2 path generation** runs in its own transaction at stage start: 5 rows × (random drift, clamp, min/max) ≈ 30 ops.
- **A Game 2 round** costs 6 ops per human (the pillar check, the private left-or-right hint, packing the result) and up to 15 per bot (its column, the check, and its plan for the next step). Two safe pillars a row, 10 rounds (D52).
- **Game 3 (Cover Duel) rounds** cost 4 to 8 ops: one `rem` per choice to reduce it to a standing cover, plus random draws for a bot or a missing human, and a coin in round 12.
- **The end-of-tournament reveal** is fetched by the browser only, split into 2048-bit chunks. It needs no transaction. Optionally one transaction can store it on-chain.

## 3. Frontend architecture

- **Wallets**
  - MetaMask connects once.
  - The app generates a burner key (stored in `localStorage` per room so a reloaded tab can rejoin).
  - One MetaMask transaction funds the burner. After that, every move, finalize and decryption permit is signed by the burner silently (D10).
  - At the end, a "Sweep" button returns the leftover ETH to MetaMask.
- **Refresh and reconnect (D20):**
  - **Session key.** By default it is derived from a MetaMask signature over a fixed, domain-scoped message: `keccak256(sig)` becomes the private key. The same wallet recovers the same key on any device.
    - Guests without MetaMask get a random key in `localStorage`, plus a "recovery link" they can save.
  - **Reload.** The app reads `localStorage` (room id, pending tx hashes), rebuilds room state from chain events, and re-decrypts the player's own private values. The permit is cached in IndexedDB and the burner can re-sign it silently.
  - **The director jumps straight to the current phase.** The camera snaps to the right shot, with a short "previously…" sting instead of a full replay.
  - **Pending work survives.** A sent transaction still lands. An interrupted reveal is redone from the `RevealQueued` event by any browser.
  - **Moves can be resubmitted until resolve.** A later submit overwrites the earlier one, so "did my move go through?" never matters.
  - **One tab per seat**, enforced with the Web Locks API. A second tab shows "playing in another tab — take over?".
  - **Accidental refresh.** A `beforeunload` warning appears while a round is live. A "Reconnecting…" state is staged in-scene: the Jumbler's screen-face shows a signal icon.
  - **If a player never comes back,** the deadline and `advance` play a random move for them, so the room never freezes.
- **Sync:** no backend. Room state is rebuilt from contract events through the RPC, with polling as a fallback. We use a proper RPC endpoint (Alchemy or Infura free tier), not a public one.
- **One event stream for the 3D scene.** The chain adapter and the local simulator both emit the same `GameEvent`s. The 3D scene depends only on the event types. That lets us build and tune the 3D before the contracts exist.
- **Preloading:** the ~50 MB FHE key download starts on the title screen.

## 4. Schedule (two tracks)

| Dates | Chain track | 3D track |
|---|---|---|
| **Nov 26–27** | Scaffold the repo. **Sepolia test:** a minimal contract with rand → makePubliclyDecryptable → decrypt → finalize, using the burner with `@zama-fhe/sdk`. Measure round latency, gas, and whether 0.11.1 works on live Sepolia. | Vite + R3F app, character pipeline test, stadium grey box, light/dark lighting rule |
| **Nov 28–Dec 1** | `Tournament` + `RevealQueue` + `TrapdoorFloor` with mock tests (section 5). Gas/HCU measured. Deployed to Sepolia, one round played against bots. | Director + simulator, a full simulated Game 1 round |
| **Dec 2–4** | Frontend chain adapter: lobby, join, solo vs 7 bots on Sepolia end to end | **Game 1 vertical slice** (final look), connected to the real chain |
| **Dec 5–7** | `HiddenPath` + tests + adapter | Stage 2 set and transition |
| **Dec 8–10** | `CoverDuel` + tests (replaced Marbles Duel, D41), linking all three stages, practice modes | Stage 3 duel set |
| **Dec 11–12** | End-of-tournament reveal, README tables, measured HCU per function | Finale replay, intro fly-through, polish, low-graphics mode, performance check |
| **Dec 13** | Final Sepolia deploy, full playtest, **make the GitHub repo public** (private since Nov 26), **submit** | Video capture (real human voice-over), X post |

**What to cut if we slip, in order:**
1. ~~Game 2 scan~~ (removed, D57)
2. Bots avoiding human tiles (D29 fallback)
3. Game 3 entirely (ship a polished two-stage tournament)

The batch re-walk is already gone (D7). A full round working on Sepolia, plus the Game 1 vertical slice, always comes first.

## 5. First milestone: tests (mock mode)

1. Solo human vs 7 bots: the room runs to a cut of exactly 4 seats.
2. Two humans plus 6 bots: both submit, and resolve fires on the second submit.
3. A human times out: `advance` after the deadline plays their random move; `advance` before the deadline reverts.
4. Shared tile (D29): two humans on one safe tile both survive, and on a trapdoor both fall. Bot picks are public (D33): distinct, never an open hole.
5. The cut to 4 when fewer than 4 survive: the refill follows the revealed priority.
6. Reveal replay guard: a second finalize with the same nonce reverts, and a wrong proof reverts.
7. ACL: no seat and no outsider can user-decrypt the floor or a bot's pick.
8. HCU and gas are reported per function through `fhevm.computeTransactionHCU`, and the test fails if a resolve goes over budget.

## 6. Risks

| Risk | Mitigation |
|---|---|
| Sepolia decryption latency is far above 10 s | Measure on day 1. Suspense loops absorb the wait. Send finalize together with the next move. Shorten round caps. |
| `@fhevm/solidity` 0.11.1 doesn't work with the live v0.13 network | Day-1 test. Fallback: solidity 0.13.4 with plugin 0.13.0-1 (alpha), dropping the OpenZeppelin stretch goal. |
| Resolve goes over the per-transaction gas cap | Split into draw and resolve transactions (budget above) |
| Relayer throttling (429) during judging | Backoff and retry. Any browser can finalize, so one stuck client doesn't block a room. |
| AI character rig quality | Fall back to a CC0 rigged character pack |
| Judge has no Sepolia ETH | Gas costs almost nothing today (15 wei). README links faucets and states the measured cost per tournament. |
| Solo build (D15): heavy workload for three games plus a high-end 3D look | Full scope (D16). Build Game 1 → 2 → 3 so there is always a working, deployable tournament. Each game must have tests passing and run on Sepolia before the next one starts. |

## 7. Open questions for the user

All four original questions are answered.

1. ~~Team~~: solo build (D15).
2. ~~D4, D5, D8, D10, D12~~: all agreed; D4 was later replaced by D27.
3. ~~Visual concept~~: agreed, with a human cast in place of the "Jumblers" (D21 to D24).
4. ~~Pouches as an ERC-7984 token~~: no. Pouches went with Marbles Duel (D41). D19 instead agreed a confidential prize token, "Jumble Chips", to be built after all three games work on Sepolia. **Not built yet.**

## 8. Status (2026-12-06)

Done: all three games with mock tests, the Sepolia deploy (latest 2026-12-07, D57), online rooms, practice modes, prize-giving and end credits, the READMEs with the gas and HCU table.

Still open:

- Jumble Chips prize token (D19) and gas sponsorship (D18): agreed, not built.
- Low-graphics mode and a performance check; intro fly-through; finale replay.
- Hosting on Vercel (D17), final deploy and playtest, video, X post, repo made public, submission (Dec 13).
