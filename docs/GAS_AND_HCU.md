# Gas and HCU per function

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
[`docs/ZAMA_API_NOTES.md`](ZAMA_API_NOTES.md).
