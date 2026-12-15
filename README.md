# Jumble Games

**A 3D game-show tournament where every secret lives encrypted on-chain.**

Eight contestants walk into the Jumble Dome, a 3D game-show stadium. Four survive the **Trapdoor Floor**, two cross the **Hidden Path**,
and one wins the **Cover Duel** and lifts the cup. The hidden floor, the hidden path and the finalists'
sealed moves are encrypted on Ethereum Sepolia with [Zama](https://docs.zama.org)'s fully homomorphic
encryption (FHE). The contracts play the game on that encrypted data, and nobody can peek: not the other
players, not a server, not even the contracts themselves.

**What the champion wins:** the **Jumble Cup**, a secret prize of 100 to 1,123 **CUP** tokens. CUP is a
confidential token built on [OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts)
(ERC7984). The amount is drawn in secret, stays encrypted on-chain, and only the champion can ever see
it.

Built for the **Zama Developer Program, Mainnet Season 5** (confidential onchain games).

> ⚠️ **Disclaimer:** This project is not audited, endorsed or operated by Zama. Use at your own risk.

[![Watch the Jumble Games demo video on YouTube](https://img.youtube.com/vi/AnTU_BtbfDk/maxresdefault.jpg)](https://youtu.be/AnTU_BtbfDk)

<p align="center"><b>▶️ <a href="https://youtu.be/AnTU_BtbfDk">Watch the demo video</a></b></p>

| | |
|---|---|
| ▶️ **Play it** | **https://jumble-games.vercel.app** (desktop browser) |
| ⛓️ **Network** | Ethereum Sepolia, [5 contracts](#the-contracts-on-sepolia) |
| 🧩 **Built with** | Zama FHEVM, OpenZeppelin Confidential Contracts (ERC7984), React + three.js |

---

## Why this game needs Zama

On a normal blockchain everything is public: contract storage, every transaction, every move waiting
to be mined. That rules out the heart of a game show.

- A **hidden trapdoor floor** could be read from storage, so everybody would stand on safe tiles.
- A **sealed move** could be copied, or answered, before it lands.
- A **fair coin or wheel** built from block data can be predicted or nudged.

The usual workarounds are a game server that knows every secret (so you have to trust it) or
commit-reveal (an extra round trip, and a losing player can simply refuse to reveal).

Zama removes both. Secrets are created, stored and computed on **while encrypted**, and only the results
the show needs are decrypted, with proofs the contracts check. There is **no game server**: the browser
talks straight to the contracts.

---

## The show

One room holds 8 seats. Invite friends with a link, and empty seats are filled by bots. Every move has a
30-second clock. The whole show runs in a 3D stadium with a host, a live crowd, commentary and an
original score.

> 🔒 marks a rule that only works because of Zama. The note under each game says how.

### Game 1 · Trapdoor Floor (8 players → 4)

- The floor has 32 tiles. Some hide trapdoors, and nobody knows which. 🔒
- Each round, every player picks a tile. Land on a trapdoor and you drop.
- The floor gets worse every round: new hidden trapdoors appear, even under tiles that held before
  (about 1 tile in 8, then 1 in 4 from round 3). 🔒
- Only the tiles somebody stood on are ever revealed. The rest of the floor stays secret forever. 🔒
- When 4 are left they go through. If too many fall at once, a **second-chance wheel** picks who goes
  through from that round's fallers. 🔒

<sub>🔐 **Zama inside:** the floor is drawn by the contract with **encrypted randomness** and kept as one
**encrypted** 32-bit value. The contract checks every pick against it **without decrypting it**, then
**publicly decrypts only the result** (who fell). The wheel spins on encrypted randomness too, so nobody
can know or nudge it in advance.</sub>

### Game 2 · Hidden Path (4 players → 2)

- Cross 5 rows of pillars. In every row only two pillars side by side hold, and the safe pair drifts from
  row to row. The path is hidden. 🔒
- Each round you step onto a pillar of your next row. **Your choice is encrypted**, so rivals see
  *whether* you advanced, never *where* you stepped, and nobody can copy the player who moves first. 🔒
- Miss, and you stay on your row to try again, but **you alone** get a hint: is the path to your left
  or your right? 🔒
- The first two across go through. After 10 rounds, the furthest go through.
- When the game ends the whole path is published, so anyone can check every round.

<sub>🔐 **Zama inside:** the path is **encrypted randomness** stored on-chain. Your step is an **encrypted
input** from your browser. The contract compares step and path **on encrypted values** and reveals one
yes/no per runner. Your hint is decrypted **for you only** (private access control plus user
decryption). Bots plan their steps on encrypted data as well, so even whoever runs them can't cheat.</sub>

### Game 3 · Cover Duel (the final, 2 players → 1 champion)

- Each finalist has 3 covers and 3 lives.
- Every round, both secretly choose a cover to **hide behind** and one of the opponent's covers to
  **shoot at**. Both moves are sealed until both are in, then they're revealed together. 🔒
- A shot at the cover your opponent hid behind costs them a life. From round 5 one cover on each side
  comes down.
- Three hits and you're out. After 8 rounds, more lives wins. If it's level, sudden death, and if round
  12 still decides nothing, an encrypted coin does. 🔒

<sub>🔐 **Zama inside:** moves are **encrypted inputs**. Nobody, the contract included, can read either
move until both are sealed, and they're **decrypted together in one batch**. That's a true simultaneous
move with no commit-reveal and no way to back out. The coin is **encrypted randomness**.</sub>

### The prize · the Jumble Cup 🏆

The champion lifts the cup on stage, then presses **Claim your cup**. That mints a secret prize of
**100 to 1,123 CUP**, drawn by the contract with encrypted randomness. **Only the champion can ever see the
amount**: on-chain it stays encrypted, and their browser decrypts it just for them. Each room pays out
once, a bot champion leaves nothing to claim, and cups can be passed on with confidential transfers.

<sub>🔐 **Zama + OpenZeppelin inside:** CUP is an **ERC7984 confidential token** built on
[OpenZeppelin Confidential Contracts](https://github.com/OpenZeppelin/openzeppelin-confidential-contracts).
Balances and transfer amounts are encrypted. The contract checks the winner itself by reading the
tournament, so there's no admin who hands out prizes.</sub>

---

## Where Zama (and OpenZeppelin) are used

| Capability | What it does in the game | Where |
|---|---|---|
| **Encrypted state** | The trapdoor floor and the hidden path live on-chain encrypted | Games 1, 2 |
| **Encrypted randomness** (`FHE.randEuint*`) | Draws the floor, the path, the second-chance wheel, the tie-break coin, bots' moves and the champion's prize | All games, prize |
| **Encrypted inputs** (with input proofs) | Your column in Game 2 and your sealed moves in Game 3 leave the browser already encrypted | Games 2, 3 |
| **Computing on encrypted data** (`and`, `select`, `lt`, `min/max`…) | Checks picks and steps against the hidden floor and path, computes hints, runs bots, without decrypting | Games 1, 2, 3 |
| **Selective public decryption** | Reveals only what the show needs: who fell, who advanced, the four duel moves at once | Games 1, 2, 3 |
| **Private access control + user decryption** (`FHE.allow`) | Your hint, your own move and your prize are readable by you and nobody else | Game 2, 3, prize |
| **Decryption proofs checked on-chain** (`FHE.checkSignatures`) | Every result is signed by Zama's key network and verified by the contract, so a reveal can't be faked or replayed | All games |
| **OpenZeppelin ERC7984** confidential token | The Jumble Cup prize: encrypted balances and transfers | Prize |

---

## How to play

You need a desktop browser. Online play needs a little Sepolia test ETH; a whole tournament costs well
under 0.001.

1. Open **https://jumble-games.vercel.app** and choose **Play online**.
2. **Connect MetaMask**, or **Play as guest**.
   - **MetaMask:** sign one message and send one small transaction (0.005 Sepolia ETH) to set up your
     *game wallet*. After that every move is signed silently, with no pop-ups.
   - **Guest:** the game makes a game wallet for you. Copy its address and top it up from a faucet:
     [Google Cloud](https://cloud.google.com/application/web3/faucet/ethereum/sepolia),
     [pk910](https://sepolia-faucet.pk910.de),
     [Alchemy](https://www.alchemy.com/faucets/ethereum-sepolia).
3. **Create a room** and share its link, **join** a friend's room, or play **Solo vs bots**: pick your
   contestant and start with the full show, Game 2 or the final. In a room, the host presses start and
   empty seats become bots.
4. Play the three games. If your 30 seconds run out, the game sends the move you had highlighted, or a
   random one.
5. Win, and **claim your cup**. At the end, the credits list **every transaction of the tournament** with
   Etherscan links, so the whole show can be checked.

**Empty wallet** in the lobby sends whatever is left in the game wallet back to you. A reload resumes
where you were, because all the state is on-chain. The rules are also in the game (title screen →
*How to play*), first-time visitors get a quick guide to the buttons, and the *Offline demo* runs the
whole show in the browser with nothing sent on-chain, from any of the three games.

---

## Fair play

Every rule that keeps the show fair is enforced by the contracts on Sepolia, not by a game server.

- **No peeking.** The trapdoor floor and the hidden path are drawn by the contract before anyone moves,
  stay encrypted, and nobody holds the key to read them: not the players, not us. A test checks that no
  player or outsider can decrypt them.
- **No copying.** Game 2 steps leave your browser already encrypted, and Cover Duel moves stay sealed until
  both finalists are in. Both moves are then revealed together, and a sealed move can't be taken back
  once the round closes.
- **No rigged luck.** The floor, the path, the second-chance wheel, the tie-break coin and the cup prize
  come from Zama's encrypted randomness, unknown to everyone until it's revealed.
- **No fake results.** Every result is decrypted by Zama's key network with a signature the contract
  checks before using it, and each result can only be applied once.
- **No stalling.** A player who walks away can't freeze the game: once the round's deadline passes,
  anyone can move the room on, and the missing move is drawn at random.
- **Check it yourself.** The end credits link every transaction of the tournament on Etherscan, and the
  Game 2 path is published when the game ends.

---

## How it works

There's no backend. Each browser rebuilds the room from contract events, encrypts moves with the Zama
SDK and sends them from the player's game wallet. A round takes two transactions: the last move makes the
contract **resolve the round on encrypted data** and mark the results for decryption. Any browser then
fetches the signed result from Zama and sends `finalize`, which **checks the proof** and opens the next
round. The show plays the reveal as soon as the result arrives, so waits are covered by the broadcast
rather than a spinner.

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

`Tournament` keeps the books (rooms, seats, stages, deadlines) and holds no secrets. Each game is its own
contract, and they share one small helper,
[`RevealQueue`](contracts/contracts/lib/RevealQueue.sol), for the reveal-and-verify step. Every design
decision and the reason for it is in [`DECISIONS.md`](DECISIONS.md).

---

## The contracts on Sepolia

| Contract | What it does | Address |
|---|---|---|
| [`Tournament`](contracts/contracts/Tournament.sol) | Rooms, seats, bots, stages, deadlines. No encrypted state. | [`0xf01bb0a3ff1A46ba1688f180C9A5733fD02925dd`](https://sepolia.etherscan.io/address/0xf01bb0a3ff1A46ba1688f180C9A5733fD02925dd) |
| [`TrapdoorFloor`](contracts/contracts/games/TrapdoorFloor.sol) | Game 1 | [`0xf7Fbf86f982bF2155D6959A90748396188bf753D`](https://sepolia.etherscan.io/address/0xf7Fbf86f982bF2155D6959A90748396188bf753D) |
| [`HiddenPath`](contracts/contracts/games/HiddenPath.sol) | Game 2 | [`0xaA1Cca26770a89c5633651ed4498D6933D7Bd56a`](https://sepolia.etherscan.io/address/0xaA1Cca26770a89c5633651ed4498D6933D7Bd56a) |
| [`CoverDuel`](contracts/contracts/games/CoverDuel.sol) | Game 3 | [`0xDf1E90577944Dc918C18dA7c6CF215066214131C`](https://sepolia.etherscan.io/address/0xDf1E90577944Dc918C18dA7c6CF215066214131C) |
| [`JumbleCup`](contracts/contracts/prize/JumbleCup.sol) | The champion's prize, an OpenZeppelin ERC7984 confidential token | [`0x46423cc88fCdE6Ed70Ed660d839E639263bA819b`](https://sepolia.etherscan.io/address/0x46423cc88fCdE6Ed70Ed660d839E639263bA819b) |

The game contracts were deployed on 2026-12-07 and `JumbleCup` on 2026-12-14. The full record is in
[`contracts/deployments/sepolia.json`](contracts/deployments/sepolia.json).

---

## Run it yourself

Node 22 is required (pinned in `.nvmrc`).

```sh
# the game
cd app
npm install
npm run dev            # http://localhost:5173

# the contracts
cd contracts
npm install
npx hardhat test       # 45 tests in mock mode, with gas and FHE-cost tables
```

The app uses a public Sepolia node by default. For more than a quick look, set `VITE_SEPOLIA_RPC` in
`app/.env.local` to an Alchemy or Infura URL. Deploying your own copy is described in
[`contracts/README.md`](contracts/README.md).

**Tests** cover full games down to the right number of survivors, the wheel, deadlines and absent
players, sealed moves, sudden death and the coin, a tournament played only by bots, who can decrypt
what, forged or replayed reveals, the private hint, and claiming the cup. `npm run smoke:sepolia` plays
a round of each game against the live deployment. Gas and FHE cost per transaction are in
[`docs/GAS_AND_HCU.md`](docs/GAS_AND_HCU.md): the heaviest transaction uses 30% of Zama's per-transaction
limit.

---

## Repository

```
app/            the game: Vite + React + TypeScript, three.js (react-three-fiber)
  src/chain/      game wallet, Zama SDK, contract event reader, per-game chain drivers
  src/stage/      the Dome, the three sets, broadcast camera, HUD, credits, cup claim
  src/audio/      original score (Tone.js) and the commentary booth
  src/front/      title screen, how to play
  src/lobby/      online lobby and rooms
contracts/      Hardhat project (from zama-ai/fhevm-hardhat-template)
  contracts/      Tournament, games/, lib/RevealQueue, prize/JumbleCup
  test/           mock-mode tests
  scripts/        Sepolia deploy, smoke test, ABI export
docs/           Zama API notes, gas and HCU, 3D direction, cast, voice script
tools/          scripts that build the cast and the commentary audio
DECISIONS.md    every design decision, dated, with the reason
```

**Stack:** Solidity 0.8.27, `@fhevm/solidity` 0.11.1, `@openzeppelin/confidential-contracts` 0.5.3,
Hardhat with `@fhevm/hardhat-plugin`; `@zama-fhe/sdk`, viem, React 19, three.js, Tone.js, zustand.

## Credits

Everything on screen is original to this project: no names, sets, costumes or music from any existing
show.

- **Contestants:** eight fictional people built by script with MakeHuman (MPFB2 in Blender) from CC0
  assets. See [`docs/CASTING.md`](docs/CASTING.md).
- **Host model and motion clips:** Mixamo.
- **Music:** generated in code with Tone.js, no samples.
- **Commentary voices:** generated locally with Kokoro (Apache-2.0).
- **Contracts template:** `zama-ai/fhevm-hardhat-template` (BSD-3-Clause-Clear, see `contracts/LICENSE`).
- **Confidential token:** OpenZeppelin Confidential Contracts (MIT).
