# jumble-games-contracts

Solidity contracts for Jumble Games on Zama FHEVM (Ethereum Sepolia). Built from
[`zama-ai/fhevm-hardhat-template`](https://github.com/zama-ai/fhevm-hardhat-template) with
`@fhevm/solidity` 0.11.1 and `@fhevm/hardhat-plugin` 0.4.2. See `../docs/ZAMA_API_NOTES.md`.

## Setup (Node 22)

Hardhat does not support Node 26. Use Node 22:

```sh
export PATH=/opt/homebrew/opt/node@22/bin:$PATH   # or: nvm use 22
cd contracts
npm install
npx hardhat compile
npx hardhat test            # mock mode; prints the RevealSpike HCU/gas table
```

`contracts/spike/RevealSpike.sol` is a throwaway contract that measures the reveal flow
(`roll` -> public decrypt -> `finalize`) and FHE op costs. `FHECounter` is the template example
and will go once the game contracts exist.

Mock-mode gas comes from the plugin's mock host contracts and may differ from real Sepolia gas.
The HCU figures use the protocol's price table.

## Sepolia spike

The script deploys `RevealSpike`, or reuses one from `SPIKE_ADDRESS`. It then runs 3 rounds of
`roll()` -> wait for the receipt -> `fhevm.publicDecrypt` through the Zama relayer (retrying with
backoff) -> `finalize()`. It logs timestamps and gas for each step, runs `stress(40)`,
`stress(80)`, `stressWide(80)` and `stressWide(100)`, and prints a summary with medians.
`stress(80)` is expected to fail because it exceeds the HCU depth limit.

1. **Get a key with Sepolia ETH.** Use a fresh throwaway wallet, then fund it from a faucet:
   - https://cloud.google.com/application/web3/faucet/ethereum/sepolia
   - https://sepolia-faucet.pk910.de (PoW)
   - https://www.alchemy.com/faucets/ethereum-sepolia

   0.05 ETH is plenty.
2. **Set the signer and, optionally, the RPC.** Use environment variables or `npx hardhat vars set <NAME>`.
   - `PRIVATE_KEY` (with or without `0x`) or `MNEMONIC`. `PRIVATE_KEY` wins if both are set.
   - `SEPOLIA_RPC_URL` is optional. Without it, the script uses Infura if `INFURA_API_KEY` is set,
     and otherwise `https://ethereum-sepolia-rpc.publicnode.com`.
   - `ZAMA_FHEVM_API_KEY` is optional, and the testnet relayer doesn't need one. The plugin reads it
     only through `npx hardhat vars set` or the `HARDHAT_VAR_ZAMA_FHEVM_API_KEY` environment variable.
3. **Run it:**

   ```sh
   export PATH=/opt/homebrew/opt/node@22/bin:$PATH
   cd contracts
   PRIVATE_KEY=0x... npx hardhat run scripts/spike-sepolia.ts --network sepolia
   # or: PRIVATE_KEY=0x... npm run spike:sepolia
   ```

   Optional settings:
   - `SPIKE_ADDRESS=0x...` reuses a deployed spike. The script prints the address after deploying.
   - `SPIKE_ITERATIONS=5` changes the number of rounds.
   - `SPIKE_SKIP_STRESS=1` skips the stress runs.

Never commit keys. `*.env` files are gitignored.
