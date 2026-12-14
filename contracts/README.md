# Jumble Games contracts

Solidity contracts for Jumble Games on Zama FHEVM (Ethereum Sepolia). Built from
[`zama-ai/fhevm-hardhat-template`](https://github.com/zama-ai/fhevm-hardhat-template) with `@fhevm/solidity` 0.11.1 and
`@fhevm/hardhat-plugin` 0.4.2. The design, the fairness claims and the gas and HCU table are in the
[root README](../README.md); verified API facts and raw measurements are in
[`docs/ZAMA_API_NOTES.md`](../docs/ZAMA_API_NOTES.md).

| File                                | What it is                                                                                                                                                               |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `contracts/Tournament.sol`          | Rooms, seats (a game wallet or a bot), stages, the alive set, deadlines. No encrypted state.                                                                             |
| `contracts/lib/RevealQueue.sol`     | Shared two-transaction public decryption: queue handles, then `finalize` with a KMS proof. Replay-guarded by a per-room nonce.                                           |
| `contracts/games/TrapdoorFloor.sol` | Game 1: encrypted 32-tile floor, public picks, second-chance wheel.                                                                                                      |
| `contracts/games/HiddenPath.sol`    | Game 2: encrypted path, encrypted columns, private hint after a miss. |
| `contracts/games/CoverDuel.sol`     | Game 3: sealed simultaneous moves, lives, sudden death, coin.                                                                                                            |
| `contracts/prize/JumbleCup.sol`     | The champion's prize: an OpenZeppelin ERC7984 confidential token. The champion of a finished room claims a random encrypted amount; it reads `Tournament` and has no owner. |
| `contracts/test/StageSkipper.sol`   | Test-only game module that ends a stage with any result, so the cup tests can finish a real `Tournament` quickly. Never deployed. |
| `contracts/test/*Harness.sol`       | Test-only subclasses that let a test set a known floor, path or move. Never deployed.                                                                                    |
| `contracts/spike/RevealSpike.sol`   | The day-1 measurement contract: reveal latency, gas per FHE operation and the HCU depth limit. Kept because the numbers in the notes come from it. Not part of the game. |

## Setup (Node 22)

Hardhat does not support Node 26. Use Node 22:

```sh
export PATH=/opt/homebrew/opt/node@22/bin:$PATH   # or: nvm use 22
cd contracts
npm install
npx hardhat compile
npx hardhat test       # mock mode: 45 tests, prints a gas and HCU table per game
```

Mock-mode gas comes from the plugin's mock host contracts; real Sepolia gas was 2.2 to 4.1 times higher for game
transactions. The HCU figures use the protocol's price table.

## Deploying to Sepolia

1. **Get a key with Sepolia ETH.** Use a fresh throwaway wallet and fund it from a faucet
   ([Google Cloud](https://cloud.google.com/application/web3/faucet/ethereum/sepolia),
   [pk910](https://sepolia-faucet.pk910.de), [Alchemy](https://www.alchemy.com/faucets/ethereum-sepolia)). 0.05 ETH is
   plenty; a full deploy cost under 0.0001 ETH when measured.
2. **Set the signer and, optionally, the RPC.** Put them in the repo-root `.env` or `contracts/.env` (both git-ignored),
   or use `npx hardhat vars set <NAME>`.
   - `PRIVATE_KEY` (with or without `0x`) or `MNEMONIC`. `PRIVATE_KEY` wins if both are set.
   - `SEPOLIA_RPC_URL` is optional. Without it the scripts use Infura if `INFURA_API_KEY` is set, and otherwise
     `https://ethereum-sepolia-rpc.publicnode.com`.
3. **Deploy, then check it:**

   ```sh
   npm run deploy:sepolia   # deploys all four contracts, registers the modules,
                            # writes deployments/sepolia.json and the app's ABI + addresses
   npm run smoke:sepolia    # plays Game 1 and one round each of Games 3 and 2 on the live contracts
   npm run deploy:cup       # deploys JumbleCup next to the recorded Tournament and adds it
                            # to deployments/sepolia.json (the app shows "Claim your cup" once it's there)
   ```

Other scripts:

| Command                                                         | What it does                                                                                                                       |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `npm run export:abi`                                            | Regenerates `app/src/chain/abi.ts` and `app/src/chain/deployments.json`. Run after any contract change.                            |
| `npm run spike:sepolia`                                         | Runs the `RevealSpike` measurements on Sepolia (`SPIKE_ADDRESS` reuses a deployed one, `SPIKE_ITERATIONS`, `SPIKE_SKIP_STRESS=1`). |
| `FUND_TO=0x… npx hardhat run scripts/fund.ts --network sepolia` | Sends test ETH from the deployer to an address.                                                                                    |
| `npx hardhat run scripts/balance.ts --network sepolia`          | Prints the deployer's balance.                                                                                                     |

The smoke test takes `SMOKE_GAMES` (default `1,3,2`) and `SMOKE_BUDGET_ETH` (default `0.02`).

Never commit keys.
