/**
 * Deploys the Jumble Games tournament to Sepolia and registers the three game modules.
 *
 *   npm run deploy:sepolia      (= hardhat run scripts/deploy-sepolia.ts --network sepolia)
 *
 * Writes contracts/deployments/sepolia.json, then regenerates app/src/chain/{abi.ts,deployments.json}.
 */
import { ethers, network } from "hardhat";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BaseContract, ContractTransactionResponse } from "ethers";
import { exportAbi } from "./export-abi";
import { assertRealNetwork, fees, log, paid, waitReceipt } from "./lib/sepolia";

// Pick-window length per round, in seconds. The next round opens inside `finalize` while browsers still play
// ~25 s of reveal animation, so each window must cover that plus the player's move.
const TRAPDOOR_ROUND_SECONDS = 75;
const HIDDEN_PATH_ROUND_SECONDS = 75;
const MARBLES_ROUND_SECONDS = 60;

type Deployed = { address: string; block: number; tx: string; gasUsed: string };

async function main() {
  assertRealNetwork();
  const [signer] = await ethers.getSigners();
  const chainId = Number((await ethers.provider.getNetwork()).chainId);
  const balance0 = await ethers.provider.getBalance(signer.address);
  log(`network=${network.name} chainId=${chainId} deployer=${signer.address} balance=${ethers.formatEther(balance0)} ETH`);
  let spent = 0n;

  async function deploy(name: string, args: unknown[]): Promise<[BaseContract, Deployed]> {
    const factory = await ethers.getContractFactory(name, signer);
    const c = await factory.deploy(...args, await fees());
    const tx = c.deploymentTransaction()!;
    log(`${name}: sent ${tx.hash}`);
    const rc = await waitReceipt(tx as ContractTransactionResponse);
    spent += paid(rc);
    const address = await c.getAddress();
    log(`${name}: ${address} block ${rc.blockNumber} gas ${rc.gasUsed}`);
    return [c, { address, block: rc.blockNumber, tx: tx.hash, gasUsed: rc.gasUsed.toString() }];
  }

  const [tournament, tDep] = await deploy("Tournament", []);
  const [, g1] = await deploy("TrapdoorFloor", [tDep.address, TRAPDOOR_ROUND_SECONDS]);
  const [, g2] = await deploy("HiddenPath", [tDep.address, HIDDEN_PATH_ROUND_SECONDS]);
  const [, g3] = await deploy("MarblesDuel", [tDep.address, MARBLES_ROUND_SECONDS]);

  const t = tournament as unknown as {
    setModule(stage: number, module: string, o: object): Promise<ContractTransactionResponse>;
    moduleOf(stage: number): Promise<string>;
  };
  for (const [stage, d] of [
    [1, g1],
    [2, g2],
    [3, g3],
  ] as const) {
    const rc = await waitReceipt(await t.setModule(stage, d.address, await fees()));
    spent += paid(rc);
    log(`setModule(${stage}, ${d.address}) block ${rc.blockNumber} gas ${rc.gasUsed}`);
  }
  for (const [stage, d] of [
    [1, g1],
    [2, g2],
    [3, g3],
  ] as const) {
    const m = await t.moduleOf(stage);
    if (m.toLowerCase() !== d.address.toLowerCase()) throw new Error(`moduleOf(${stage}) = ${m}, expected ${d.address}`);
  }

  let commit = "unknown";
  try {
    commit = execSync("git rev-parse --short HEAD", { cwd: __dirname }).toString().trim();
  } catch {
    // not a git checkout
  }

  const record = {
    network: "sepolia",
    chainId,
    deployer: signer.address,
    deployedAt: new Date().toISOString(),
    gitCommit: commit,
    roundSeconds: {
      TrapdoorFloor: TRAPDOOR_ROUND_SECONDS,
      HiddenPath: HIDDEN_PATH_ROUND_SECONDS,
      MarblesDuel: MARBLES_ROUND_SECONDS,
    },
    contracts: {
      Tournament: tDep,
      TrapdoorFloor: g1,
      HiddenPath: g2,
      MarblesDuel: g3,
    },
    modules: { "1": g1.address, "2": g2.address, "3": g3.address },
  };
  const dir = resolve(__dirname, "../deployments");
  mkdirSync(dir, { recursive: true });
  writeFileSync(resolve(dir, "sepolia.json"), JSON.stringify(record, null, 2) + "\n");
  log(`wrote ${resolve(dir, "sepolia.json")}`);
  exportAbi();

  log(`total spent ${ethers.formatEther(spent)} ETH`);
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
