/**
 * Deploys JumbleCup (the champion's confidential prize, an OpenZeppelin ERC7984 token) next to the
 * tournament already on Sepolia. Touches nothing else: the game contracts and their addresses stay.
 *
 *   npm run deploy:cup      (= hardhat run scripts/deploy-cup.ts --network sepolia)
 *
 * Adds `contracts.JumbleCup` to contracts/deployments/sepolia.json, then regenerates
 * app/src/chain/{abi.ts,deployments.json}. The app shows "Claim your cup" once that entry exists.
 */
import { ethers, network } from "hardhat";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ContractTransactionResponse } from "ethers";
import { exportAbi } from "./export-abi";
import { assertRealNetwork, fees, log, paid, waitReceipt } from "./lib/sepolia";

async function main() {
  assertRealNetwork();
  const file = resolve(__dirname, "../deployments/sepolia.json");
  const record = JSON.parse(readFileSync(file, "utf8"));
  const tournament: string = record.contracts.Tournament.address;
  if (record.contracts.JumbleCup) throw new Error(`JumbleCup already deployed at ${record.contracts.JumbleCup.address}`);

  const [signer] = await ethers.getSigners();
  log(`network=${network.name} deployer=${signer.address} tournament=${tournament}`);

  const c = await (await ethers.getContractFactory("JumbleCup", signer)).deploy(tournament, await fees());
  const tx = c.deploymentTransaction()!;
  log(`JumbleCup: sent ${tx.hash}`);
  const rc = await waitReceipt(tx as ContractTransactionResponse);
  const address = await c.getAddress();
  log(`JumbleCup: ${address} block ${rc.blockNumber} gas ${rc.gasUsed} paid ${ethers.formatEther(paid(rc))} ETH`);

  record.contracts.JumbleCup = { address, block: rc.blockNumber, tx: tx.hash, gasUsed: rc.gasUsed.toString() };
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  log(`wrote ${file}`);
  exportAbi();
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
