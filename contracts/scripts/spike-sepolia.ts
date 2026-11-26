/**
 * Sepolia latency / gas spike for the reveal flow.
 *
 *   npx hardhat run scripts/spike-sepolia.ts --network sepolia
 *
 * Env (all optional):
 *   SPIKE_ADDRESS     reuse an already deployed RevealSpike instead of deploying a new one
 *   SPIKE_ITERATIONS  number of roll -> decrypt -> finalize rounds (default 3)
 *   SPIKE_SKIP_STRESS set to 1 to skip the stress() measurements
 *
 * Signer / RPC come from hardhat.config.ts (PRIVATE_KEY or MNEMONIC, SEPOLIA_RPC_URL / INFURA_API_KEY).
 */
import { ethers, fhevm, network } from "hardhat";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";
import { RevealSpike, RevealSpike__factory } from "../types";

const ITERATIONS = Number(process.env.SPIKE_ITERATIONS ?? "3");
const DECRYPT_TIMEOUT_MS = 10 * 60_000;

type Round = {
  k: number;
  nonce: bigint;
  submitMs: number; // roll() called -> tx hash returned by RPC
  sendToMinedMs: number; // tx hash -> receipt
  minedToDecryptMs: number; // receipt -> publicDecrypt returned values
  decryptAttempts: number;
  finalizeMs: number; // finalize() called -> receipt
  totalMs: number;
  rollGas: bigint;
  finalizeGas: bigint;
  rollHCU?: number;
};

const t0 = Date.now();
function log(msg: string) {
  const now = new Date();
  console.log(`[${now.toISOString()} +${((now.getTime() - t0) / 1000).toFixed(1)}s] ${msg}`);
}

/**
 * EIP-1559 fees from the live base fee. Hardhat's automatic pricing falls back to ~1 gwei,
 * which on today's Sepolia (base fee ~15 wei) overprices an 11.7M-gas deploy ~60 million-fold.
 */
async function fees() {
  const block = await ethers.provider.getBlock("latest");
  const base = block?.baseFeePerGas ?? 1_000_000_000n;
  const prio = BigInt(await network.provider.send("eth_maxPriorityFeePerGas", []));
  const maxPriorityFeePerGas = prio > 1_000n ? prio : 1_000n;
  return { maxPriorityFeePerGas, maxFeePerGas: base * 3n + maxPriorityFeePerGas };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

async function waitReceipt(tx: ContractTransactionResponse): Promise<TransactionReceipt> {
  const receipt = await tx.wait();
  if (!receipt) throw new Error(`no receipt for ${tx.hash}`);
  if (receipt.status !== 1) throw new Error(`tx ${tx.hash} failed (status ${receipt.status})`);
  return receipt;
}

function tryHCU(receipt: TransactionReceipt): number | undefined {
  try {
    return fhevm.computeTransactionHCU(receipt).globalHCU;
  } catch {
    return undefined;
  }
}

async function publicDecryptWithRetry(handles: string[]) {
  const start = Date.now();
  let delay = 2_000;
  let attempts = 0;
  for (;;) {
    attempts++;
    try {
      const res = await fhevm.publicDecrypt(handles);
      return { res, attempts };
    } catch (e) {
      const msg = (e as Error).message?.split("\n")[0]?.slice(0, 160);
      if (Date.now() - start > DECRYPT_TIMEOUT_MS) {
        throw new Error(`publicDecrypt still failing after ${attempts} attempts: ${msg}`);
      }
      log(`  publicDecrypt attempt ${attempts} not ready (${msg}); retry in ${sec(delay)}`);
      await sleep(delay);
      delay = Math.min(Math.round(delay * 1.5), 15_000);
    }
  }
}

async function main() {
  if (network.name === "hardhat" || network.name === "localhost") {
    throw new Error("This script is for a real network. Run with --network sepolia.");
  }
  log(`network=${network.name} chainId=${(await ethers.provider.getNetwork()).chainId}`);

  log("initialising FHEVM CLI API (relayer-sdk instance; first run downloads keys)...");
  await fhevm.initializeCLIApi();
  log("FHEVM CLI API ready");

  const [signer] = await ethers.getSigners();
  const balance = await ethers.provider.getBalance(signer.address);
  log(`signer=${signer.address} balance=${ethers.formatEther(balance)} ETH`);
  if (balance === 0n) throw new Error("Signer has no Sepolia ETH. Fund it from a faucet first.");

  let spike: RevealSpike;
  if (process.env.SPIKE_ADDRESS) {
    spike = RevealSpike__factory.connect(process.env.SPIKE_ADDRESS, signer);
    log(`using existing RevealSpike at ${process.env.SPIKE_ADDRESS}`);
  } else {
    log("deploying RevealSpike...");
    const factory = new RevealSpike__factory(signer);
    spike = await factory.deploy(await fees());
    const dtx = spike.deploymentTransaction();
    await spike.waitForDeployment();
    const drc = dtx ? await dtx.wait() : null;
    log(`deployed RevealSpike at ${await spike.getAddress()} (gas ${drc?.gasUsed ?? "?"})`);
    log(`  -> reuse it next time with SPIKE_ADDRESS=${await spike.getAddress()}`);
  }

  const rounds: Round[] = [];
  for (let k = 1; k <= ITERATIONS; k++) {
    log(`--- round ${k}/${ITERATIONS} ---`);
    const tStart = Date.now();
    const rollTx = await spike.roll(await fees());
    const tSent = Date.now();
    log(`roll() sent ${rollTx.hash}`);
    const rollRc = await waitReceipt(rollTx);
    const tMined = Date.now();
    log(`roll() mined in block ${rollRc.blockNumber}, gas ${rollRc.gasUsed}`);

    // Read handles + nonce from the event in this receipt (never from state before the receipt).
    let nonce: bigint | undefined;
    let handles: string[] = [];
    for (const lg of rollRc.logs) {
      try {
        const parsed = spike.interface.parseLog(lg);
        if (parsed?.name === "RevealQueued") {
          nonce = parsed.args[0] as bigint;
          handles = [...(parsed.args[1] as string[])];
        }
      } catch {
        // not our event
      }
    }
    if (nonce === undefined || handles.length !== 9) throw new Error("RevealQueued event not found in roll receipt");

    const { res, attempts } = await publicDecryptWithRetry(handles);
    const tReady = Date.now();
    const values = handles.map((h) => String(res.clearValues[h as `0x${string}`]));
    log(`publicDecrypt ready after ${attempts} attempt(s): [${values.join(", ")}]`);

    const finTx = await spike.finalize(nonce, res.abiEncodedClearValues, res.decryptionProof, await fees());
    log(`finalize() sent ${finTx.hash}`);
    const finRc = await waitReceipt(finTx);
    const tFinal = Date.now();
    log(`finalize() mined in block ${finRc.blockNumber}, gas ${finRc.gasUsed}`);

    rounds.push({
      k,
      nonce,
      submitMs: tSent - tStart,
      sendToMinedMs: tMined - tSent,
      minedToDecryptMs: tReady - tMined,
      decryptAttempts: attempts,
      finalizeMs: tFinal - tReady,
      totalMs: tFinal - tStart,
      rollGas: rollRc.gasUsed,
      finalizeGas: finRc.gasUsed,
      rollHCU: tryHCU(rollRc),
    });
  }

  const stressRows: string[] = [];
  if (process.env.SPIKE_SKIP_STRESS !== "1") {
    // stress = fully dependent chain (stress(80) is expected to revert: HCU depth > 5M at ~68 ops).
    // stressWide = same op mix over 8 independent lanes, i.e. the Game 1 shape.
    const runs: [string, () => Promise<ContractTransactionResponse>][] = [
      ["stress(40)", async () => spike.stress(40, await fees())],
      ["stress(80)", async () => spike.stress(80, await fees())],
      ["stressWide(80)", async () => spike.stressWide(80, await fees())],
      ["stressWide(100)", async () => spike.stressWide(100, await fees())],
    ];
    for (const [name, send] of runs) {
      log(`${name}...`);
      try {
        const tx = await send();
        const rc = await waitReceipt(tx);
        const hcu = tryHCU(rc);
        const row = `${name.padEnd(16)} gas ${rc.gasUsed.toString().padStart(10)}  HCU ${hcu ?? "n/a"}  tx ${tx.hash}`;
        stressRows.push(row);
        log(row);
      } catch (e) {
        const row = `${name.padEnd(16)} FAILED: ${(e as Error).message.split("\n")[0].slice(0, 200)}`;
        stressRows.push(row);
        log(row);
      }
    }
  }

  console.log("\n================ SEPOLIA SPIKE SUMMARY ================");
  console.log(`contract ${await spike.getAddress()}   rounds ${rounds.length}`);
  console.log(
    "round | nonce | submit | send->mined | mined->decrypt (tries) | finalize | total  | roll gas | finalize gas | roll HCU",
  );
  for (const r of rounds) {
    console.log(
      [
        String(r.k).padStart(5),
        String(r.nonce).padStart(5),
        sec(r.submitMs).padStart(6),
        sec(r.sendToMinedMs).padStart(11),
        `${sec(r.minedToDecryptMs)} (${r.decryptAttempts})`.padStart(22),
        sec(r.finalizeMs).padStart(8),
        sec(r.totalMs).padStart(6),
        r.rollGas.toString().padStart(8),
        r.finalizeGas.toString().padStart(12),
        String(r.rollHCU ?? "n/a").padStart(8),
      ].join(" | "),
    );
  }
  console.log(
    `median: send->mined ${sec(median(rounds.map((r) => r.sendToMinedMs)))}, ` +
      `mined->decrypt-ready ${sec(median(rounds.map((r) => r.minedToDecryptMs)))}, ` +
      `finalize ${sec(median(rounds.map((r) => r.finalizeMs)))}, ` +
      `total ${sec(median(rounds.map((r) => r.totalMs)))}`,
  );
  if (stressRows.length) {
    console.log("\nstress:");
    for (const row of stressRows) console.log("  " + row);
  }
  console.log("=======================================================\n");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
