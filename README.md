# Jumble Games

A three-game elimination tournament played inside a 3D game-show stadium, where every secret lives
encrypted on-chain. Eight contestants enter the Dome, four survive the Trapdoor Floor, two cross the
Hidden Path, and one wins the Cover Duel. The hidden floor, the hidden path and the finalists' sealed
moves are FHE ciphertexts on Ethereum Sepolia, computed on with [Zama FHEVM](https://docs.zama.org)
and opened only by threshold decryption with proofs the contracts check.

Built for the Zama Developer Program, Mainnet Season 5, Confidential Gaming bounty.

- **Network:** Ethereum Sepolia (chain id 11155111)
- **Live build:** https://jumble-games.vercel.app
- **Demo video:** _link added at submission_

## Why this game needs Zama

On an ordinary chain, contract storage and pending transactions are public, so a game can't keep a
secret floor, a secret path or a sealed move. The usual workarounds are a trusted game server, which
knows every secret, or commit-reveal, which adds a round trip and lets a player stall by never
revealing. Every feature below depends on a specific Zama FHEVM capability.

| # | What you see in the game | Without Zama | Zama feature that makes it possible |
|---|---|---|---|
| 1 | **Game 1: a floor with hidden trapdoors.** Some of the 32 tiles drop you, new trapdoors appear every round, and nobody can tell which tiles they are. | The layout would be readable from storage, so everyone would stand on safe tiles. | **Encrypted state** (`euint32` bitmask) drawn with **encrypted randomness** (`FHE.randEuint32`) |
| 2 | **Game 1: who fell is revealed, the floor is not.** Only the tiles somebody stood on are opened. The rest of the floor stays secret forever. | Checking a step means reading the whole layout. | **Computation on ciphertexts** (`FHE.and`, `FHE.shl`, `FHE.ne`) and **selective public decryption** (`FHE.makePubliclyDecryptable`) of just the result bits |
| 3 | **Game 1: a fair second-chance wheel.** | On-chain randomness (blockhash, prevrandao) can be predicted or nudged. | **Encrypted randomness** (`FHE.randEuint*`), unknown to everyone until it's decrypted |
| 4 | **Game 2: a hidden path.** 5 rows, each with 2 secret safe pillars. | Same problem as the floor: the path is in readable storage. | **Encrypted state** (`euint8` rows) and **encrypted randomness** (`FHE.randEuint8`) |
| 5 | **Game 2: secret column choices.** Runners can't copy the player who moves first. | Moves sit in the mempool in the clear and can be copied or front-run. | **Encrypted inputs** (`externalEuint8`, `FHE.fromExternal` with input proofs) |
| 6 | **Game 2: a private hint after a miss.** Only the runner who fell learns which side the path is on. | A contract can't tell one player something the others can't read. | **Access control** (`FHE.allow`) and **user decryption**: only that player holds the key to their hint |
| 7 | **Game 2: one public bit per runner.** Everyone sees "advanced: yes/no". Columns stay hidden, and the path is published only when the game ends. | Revealing the result would reveal the inputs. | **Encrypted comparisons and branching** (`FHE.select`, `FHE.lt`, `FHE.or`, `FHE.min/max`), then decrypting only the output |
| 8 | **Games 2 and 3: bots that can't cheat.** A bot's plan is hidden, including from whoever runs it. | Bot logic and choices are public, or need a trusted server. | **Encrypted state and randomness** computed inside the contract |
| 9 | **Game 3: sealed simultaneous moves.** Each finalist picks a cover to hide behind and one to shoot at. Nobody, the contract included, can read a move until both are sealed. | The second mover sees the first move, or commit-reveal lets a player refuse to reveal. | **Encrypted inputs** revealed together in one batch (`FHE.makePubliclyDecryptable`) |
| 10 | **Game 3: a fair tie-break coin.** | Same problem as the wheel. | **Encrypted randomness** (`FHE.randEbool`) |
| 11 | **No server, no admin, anyone can audit.** Every result is a decryption the contract verifies, so a reveal can't be forged or replayed. | You would have to trust a backend that knows every secret. | **Threshold decryption** by Zama's KMS, with **decryption proofs checked on-chain** (`FHE.checkSignatures`) |

In short, Zama gives the contracts hidden state, hidden inputs, hidden randomness and computation on
secrets. It also controls exactly who can see what and when, and proves every reveal on-chain.

## The three games

| | Game | Players | What is encrypted | What becomes public, and when |
|---|---|---|---|---|
| 1 | **Trapdoor Floor** | 8 → 4 | The floor: 32 tiles as one `euint32` bitmask, with fresh hidden trapdoors added every round. The second-chance wheel's random word. | After each round: only the floor bits under tiles somebody stood on, and the wheel word. The rest of the floor is never revealed. |
| 2 | **Hidden Path** | 4 → 2 | The path (5 `euint8` rows, 2 safe pillars a row), every player's column each round, each player's hint after a step (is the path to my right?), the bots' plans. | After each round: one "advanced: yes/no" bit per runner and a tie-break word. Columns and hints are never decrypted publicly. The path is published when the game ends. |
| 3 | **Cover Duel** | 2 → 1 | Both finalists' moves (the cover they hide behind, the cover they shoot at), a bot's moves, the tie-break coin. | Once both moves are sealed: all four choices together. Nobody, the contract included, can read a move earlier. |

The rules in plain words are in the game itself (title screen → *How to play*). Every design decision
and the reason for it is in [`DECISIONS.md`](DECISIONS.md).

## How to play

You need a desktop browser. Practice needs nothing else; online play needs a little Sepolia ETH.

1. Open the game and choose **Play online** (Sepolia). A small *Offline demo* link under the menu runs a
   simulated tournament in the browser with nothing sent on-chain, useful only for a quick look at the show.
2. Online, either connect MetaMask or play as a guest.
   - **MetaMask:** you sign one message. The game derives a *game wallet* from that signature, so the
     same wallet gets the same game wallet on any device. One MetaMask transaction then sends it
     0.005 Sepolia ETH. After that every move is signed silently by the game wallet, with no pop-ups.
   - **Guest:** the game makes a local game wallet. Copy its address and fund it from a faucet.
3. Create a room and share its link (`?room=N`), join one by link or number, or play solo against bots.
   The host starts the room and empty seats become bots.
4. You have 30 seconds for every move. If the clock runs out, your browser sends the choice you had
   highlighted, or a random one.
5. When the champion is crowned, the end credits list every transaction of the room with links to
   Sepolia Etherscan, so the whole tournament can be checked.
6. **Empty wallet** in the lobby sends whatever is left in the game wallet back to you.

Faucets: [Google Cloud](https://cloud.google.com/application/web3/faucet/ethereum/sepolia),
[pk910 (proof of work)](https://sepolia-faucet.pk910.de),
[Alchemy](https://www.alchemy.com/faucets/ethereum-sepolia).
A whole tournament costs well under 0.001 Sepolia ETH at the fees we measured.

A reload resumes the game where it was: all state is on-chain, and only one tab can control a seat.

## Run it locally

Node 22 is required (pinned in `.nvmrc`; Hardhat does not support Node 26).

```sh
# the game
cd app
npm install
npm run dev            # http://localhost:5173

# the contracts
cd contracts
npm install
npx hardhat test       # mock mode: 45 tests, prints gas and HCU per function
```

The app talks to the contracts recorded in `app/src/chain/deployments.json`. It uses a public
Sepolia node by default; set `VITE_SEPOLIA_RPC` in `app/.env.local` to an Alchemy or Infura URL
for anything beyond a quick look, because the public node rate-limits.

Useful URLs: `/?practice` (offline Game 1), `/?game=2` and `/?game=3` (offline Games 2 and 3),
`/?game=2&watch` (offline Game 2 from the audience), `/?room=N` (join online room N).

Deploying your own copy is described in [`contracts/README.md`](contracts/README.md).

## Contracts on Sepolia

Deployed 2026-12-07. The full record is [`contracts/deployments/sepolia.json`](contracts/deployments/sepolia.json).

| Contract | Role | Address |
|---|---|---|
| `Tournament` | Rooms, seats, bots, stages, deadlines. Holds no encrypted state. | [`0xf01bb0a3ff1A46ba1688f180C9A5733fD02925dd`](https://sepolia.etherscan.io/address/0xf01bb0a3ff1A46ba1688f180C9A5733fD02925dd) |
| `TrapdoorFloor` | Game 1 | [`0xf7Fbf86f982bF2155D6959A90748396188bf753D`](https://sepolia.etherscan.io/address/0xf7Fbf86f982bF2155D6959A90748396188bf753D) |
| `HiddenPath` | Game 2 | [`0xaA1Cca26770a89c5633651ed4498D6933D7Bd56a`](https://sepolia.etherscan.io/address/0xaA1Cca26770a89c5633651ed4498D6933D7Bd56a) |
| `CoverDuel` | Game 3 | [`0xDf1E90577944Dc918C18dA7c6CF215066214131C`](https://sepolia.etherscan.io/address/0xDf1E90577944Dc918C18dA7c6CF215066214131C) |
| `JumbleCup` | The champion's secret prize: an OpenZeppelin ERC7984 confidential token. Added 2026-12-14; reads `Tournament`, changes nothing in it. | [`0x46423cc88fCdE6Ed70Ed660d839E639263bA819b`](https://sepolia.etherscan.io/address/0x46423cc88fCdE6Ed70Ed660d839E639263bA819b) |

### The champion's secret prize (OpenZeppelin ERC7984)

[`JumbleCup`](contracts/contracts/prize/JumbleCup.sol) is a confidential token built on
[OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts)
(`ERC7984`). When a tournament ends, its champion calls `claimCup(roomId)` and receives a random
prize of 100 to 1123 CUP drawn with `FHE.randEuint64`. The amount is never public: only the champion
can decrypt their balance, and cups move with ERC7984 confidential transfers. The contract checks the
finished room and the winning seat by reading `Tournament`, so it has no owner and needs no change to
the game contracts. Each room pays out once, and a bot champion leaves nothing to claim.
On the champion screen of an online game, **Claim your cup** mints it and shows the amount to the
champion alone. Tests: [`test/JumbleCup.ts`](contracts/test/JumbleCup.ts) (mock mode).

## How it works

One round, from a player's move to the next round opening:

```mermaid
sequenceDiagram
    autonumber
    actor P as Player
    participant B as Browser (game wallet)
    participant G as Game contract (Sepolia)
    participant C as Zama coprocessor
    participant K as Zama KMS (via relayer)

    P->>B: choose a column (Game 2) or covers (Game 3)
    B->>B: encrypt the move with the Zama SDK
    B->>G: send move (ciphertext + input proof)
    G->>G: FHE.fromExternal checks the proof
    Note over B,G: Game 1 tile picks are sent in the clear, the floor under them stays encrypted
    Note over G,C: last move in, or deadline passed and anyone calls advance()
    G->>C: resolve the round on ciphertexts (FHE.and, select, lt...)
    C-->>G: encrypted results
    G->>G: makePubliclyDecryptable(results), emit RevealQueued
    B->>K: request public decryption of the result handles
    K-->>B: cleartexts + threshold signatures
    B->>P: play the reveal on stage
    B->>G: finalize(cleartexts, proof)
    G->>G: FHE.checkSignatures, apply result, open next round
    opt a player missed the path (Game 2)
        B->>K: user decryption of their own hint
        K-->>B: hint, readable by this player only
    end
```

- **Players call the game contracts directly.** An encrypted input's proof is bound to the contract
  that calls `FHE.fromExternal` and to the transaction sender, so moves go straight to the game
  module from the game wallet. `Tournament` only keeps the books, and only the current stage's
  module can change a room.
- **One round is two transactions.** The last player's move (or `advance()` after the deadline)
  resolves the round on ciphertexts and queues the result handles for public decryption. Any browser
  then fetches the KMS-signed cleartexts and sends `finalize`, which verifies the proof with
  `FHE.checkSignatures`, applies the result and opens the next round in the same transaction.
- **`RevealQueue`** (`contracts/contracts/lib/RevealQueue.sol`) is the shared helper for that flow.
  Each reveal has a per-room nonce that finalizes once, so a proof can't be replayed, and the proof
  is bound to the stored handles in order, so cleartexts can't be swapped.
- **No backend.** Each browser rebuilds the room from contract events. Any seated browser can send
  `finalize` or `advance`, so one stuck client never blocks a room, and a player who never comes back
  gets a random move at the deadline.
- **The reveal is played as soon as the proof arrives.** The browser shows the result when the relayer
  returns the signed decryption; the on-chain `finalize` follows in the background. Every wait is
  covered by the show (suspense scenes, set changes), never a bare spinner.

### Where Zama does the work (summary per game)

| | Encrypted randomness | Encrypted inputs | Computed on ciphertexts | Private (user) decryption | Public decryption with proof |
|---|---|---|---|---|---|
| Trapdoor Floor | trapdoors, wheel | – (picks are public: a tile says nothing about the floor) | `floor AND occupiedTiles` | – | verdict, wheel |
| Hidden Path | path, bot steps, tie-break, missed moves | column | pillar check per step, the left-or-right hint, each bot's next plan | your hint, your own column | advanced bits, tie-break; the path at the end |
| Cover Duel | bot moves, missed moves, coin | hide and shoot, sealed together | reduce each choice to a standing cover | your own sealed move | all four choices, coin |

## Fairness: what we claim and what we don't

**What the contracts guarantee**

- The floor and the path are drawn inside the contract from Zama's encrypted randomness before any
  move, are never overwritten by anything a player sends, and nobody holds a decryption right to
  them. A test asserts that no seat and no outsider can decrypt the floor, the path or another
  player's column.
- In the Cover Duel a move is an encrypted input. It stays sealed until both finalists have sealed
  (or the deadline has passed), it can be changed only until the round resolves, it can't be
  withheld after that, and both are revealed in one batch.
  A bot's move is drawn from encrypted randomness in the resolve, so there is nothing to see early.
- In the Hidden Path a miss comes with a hint that only the player who fell can decrypt: which side
  the path is on. The contract computes it on ciphertexts when the round resolves, after the step
  can no longer be changed, so it can't be used to try a pillar and take it back. Bots play on the
  same two facts (held or not, left or right) and nothing else.
- Every public result is a KMS-signed decryption that the contract verifies before applying it.
  Anyone may submit it, nobody can forge it, and it applies once.
- A player who stops responding can't freeze a room or gain from stalling: after the deadline anyone
  can call `advance()` and the missing move is drawn at random.

**What we don't claim**

- **Zama's randomness is not a VRF.** A draw can't be verified by a player the way a VRF output can.
  It is produced by the coprocessor from a public seed, and seeing the cleartext early would take a
  colluding threshold of the KMS. We rely on that trust assumption and say so.
- **The untouched part of the Game 1 floor is never opened.** Only tiles somebody stood on are
  revealed, so a full after-the-fact audit of the floor is not available. The Game 2 path is
  published when Game 2 ends and can be checked against every round's results.
- **Game 1 bots are placed from public block randomness**, not encrypted randomness. A bot can't see
  the floor either, so its tile carries no secret, but a block proposer could in principle influence
  where bots stand.
- **Game 3 moves become public every round.** Zama's role there is commitment: simultaneous sealed
  moves with no commit-reveal round trip and no way to back out.

## Gas and HCU per function

Measured in mock mode with `fhevm.computeTransactionHCU` by the test suite (`npx hardhat test` prints
these tables), worst case seen per label. The protocol limits are 20,000,000 HCU per transaction and
5,000,000 HCU of sequential depth; the depth limit is the one that binds, so every resolve works in
wide, shallow lanes.

| Transaction | FHE ops | Gas (mock) | HCU | HCU depth |
|---|---|---|---|---|
| **Game 1** `createPracticeRoom(1)`, includes opening round 1 | 5 | 419,411 | 136,000 | 88,000 |
| `pick()`, last human → resolve | 2 | 295,409 | 56,000 | 32,000 |
| `advance()`, auto-pick + resolve | 2 | 301,853 | 56,000 | 32,000 |
| `finalize()` → opens round 2 | 6 | 317,152 | 168,000 | 120,000 |
| `finalize()` → opens round 3+ | 4 | 306,640 | 112,000 | 88,000 |
| `finalize()` → opens round 3+ and resolves a bots-only round | 6 | 428,191 | 168,000 | 120,000 |
| `finalize()` → Game 1 ends, Game 2 starts (path drawn) | 26 | 689,601 | 3,695,000 | 1,843,000 |
| `finalize()` → Game 1 ends, Game 2 starts and resolves a bots-only round | 72 | 1,496,245 | 6,043,128 | 1,843,000 |
| **Game 2** `createPracticeRoom(2)`, path drawn | 26 | 708,755 | 3,695,000 | 1,843,000 |
| `step()`, last human → resolve with hint (3 bots) | 53 | 1,003,291 | 2,984,128 | 600,032 |
| `advance()`, random column + resolve, round 1 (3 bots) | 42 | 922,707 | 2,038,128 | 300,032 |
| `finalize()` → opens the next round | 0 | 150,760 | 0 | 0 |
| `finalize()` → opens and resolves a bots-only round (4 bots) | 62 | 1,035,841 | 3,640,128 | 632,032 |
| `finalize()` → Game 2 ends, path published, Game 3 starts | 0 | 375,750 | 0 | 0 |
| **Game 3** `createPracticeRoom(3)`, opens round 1 | 0 | 297,417 | 0 | 0 |
| `move()`, last human → resolve (two humans) | 4 | 719,477 | 1,760,000 | 440,000 |
| `move()`, human vs bot → resolve | 6 | 731,434 | 1,806,000 | 463,000 |
| `move()`, last human → resolve, coin round | 4 | 807,988 | 1,779,000 | 440,000 |
| `advance()`, random move for one human + resolve | 6 | 478,174 | 1,806,000 | 463,000 |
| `finalize()` → opens and resolves a bot-vs-bot round | 8 | 470,340 | 1,852,000 | 463,000 |

The heaviest transaction uses 30% of the HCU limit, and the deepest uses 37% of the depth limit. In
Game 2 a bot's first step is a single random draw, so round 1 costs less than later rounds.

**On real Sepolia.** HCU follows the protocol's price table and should match. Gas is higher: on our
first Sepolia deployment the same game transactions cost 2.2 to 4.1 times their mock gas, which comes
from Sepolia's pricing of new storage slots and not from FHE. One reveal step (move mined, decryption
ready, `finalize` mined) took about 20 seconds at the median; a Cover Duel round on the 2026-12-04
deployment took 16.6 s to mine, 4.2 s to decrypt and 6.4 s to finalize. The raw numbers are in
[`docs/ZAMA_API_NOTES.md`](docs/ZAMA_API_NOTES.md).

## Tests

`npx hardhat test` in `contracts/` runs 40 mock-mode tests: full games to the right number of
survivors, the second-chance wheel, shared tiles, deadlines and `advance()`, sealed moves, sudden
death and the coin, a whole tournament played by bots only, access control on every ciphertext, and
rejected duplicate, stale and forged `finalize` calls, the private hint, and bots that always close in on
the path. `npm run smoke:sepolia` plays a round of each
game against the live deployment.

## Repository

```
app/          the game: Vite + React + TypeScript, react-three-fiber
  src/chain/    session (game wallet), Zama SDK, event poller, per-game chain drivers
  src/stage/    the Dome, the three sets, shared broadcast camera, HUD, end credits
  src/audio/    procedural score (Tone.js) and the commentary booth
  src/front/    title screen, how to play
  src/lobby/    online lobby and rooms
contracts/    Hardhat project (from zama-ai/fhevm-hardhat-template)
  contracts/    Tournament, lib/RevealQueue, games/{TrapdoorFloor,HiddenPath,CoverDuel}
  test/         mock-mode tests, with gas and HCU tables
  scripts/      Sepolia deploy, smoke test, ABI export
docs/         build plan, verified Zama API notes, 3D direction, cast, voice script
tools/        scripts that build the cast and the commentary audio
DECISIONS.md  every decision, dated, with the reason
```

## Stack

- Contracts: Solidity 0.8.27, `@fhevm/solidity` 0.11.1, `@fhevm/hardhat-plugin` 0.4.2.
- Frontend: `@zama-fhe/sdk` 3.8.0, viem, React 19, three.js with react-three-fiber, Tone.js, zustand.

## Credits and assets

Everything on screen is original to this project: no names, sets, costumes or music from any existing
show.

- **Contestants:** eight fictional people built by script with MakeHuman (MPFB2 in Blender) from CC0
  assets. See [`docs/CASTING.md`](docs/CASTING.md).
- **Host model and motion clips:** Mixamo.
- **Music:** generated in code with Tone.js; no samples.
- **Commentary voices:** generated locally with Kokoro (Apache-2.0).
- **Contracts template:** `zama-ai/fhevm-hardhat-template` (BSD-3-Clause-Clear, see `contracts/LICENSE`).
