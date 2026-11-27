/**
 * Shared helpers for the real-network scripts (deploy-sepolia, smoke-sepolia).
 * Fee and poll logic follow scripts/spike-sepolia.ts.
 */
import { ethers, fhevm, network } from "hardhat";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";

export const t0 = Date.now();

export function log(msg: string) {
  const now = new Date();
  console.log(`[${now.toISOString().slice(11, 19)} +${((now.getTime() - t0) / 1000).toFixed(1)}s] ${msg}`);
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const sec = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

/** Priority-fee floor in wei (override with PRIORITY_WEI). 1e6 wei is still ~free but lands in the next block. */
const PRIORITY_FLOOR = BigInt(process.env.PRIORITY_WEI ?? "1000000");

/**
 * Explicit EIP-1559 fees from the live base fee. Hardhat's automatic pricing falls back to ~1 gwei,
 * which on today's Sepolia (base fee ~17 wei) overprices every tx by ~60 million-fold.
 */
export async function fees() {
  const block = await ethers.provider.getBlock("latest");
  const base = block?.baseFeePerGas ?? 1_000_000_000n;
  const prio = BigInt(await network.provider.send("eth_maxPriorityFeePerGas", []));
  const maxPriorityFeePerGas = prio > PRIORITY_FLOOR ? prio : PRIORITY_FLOOR;
  return { maxPriorityFeePerGas, maxFeePerGas: base * 3n + maxPriorityFeePerGas };
}

export async function waitReceipt(tx: ContractTransactionResponse): Promise<TransactionReceipt> {
  const receipt = await tx.wait();
  if (!receipt) throw new Error(`no receipt for ${tx.hash}`);
  if (receipt.status !== 1) throw new Error(`tx ${tx.hash} failed (status ${receipt.status})`);
  return receipt;
}

/** ETH actually paid by a receipt (gasUsed * effective gas price). */
export function paid(receipt: TransactionReceipt): bigint {
  return receipt.gasUsed * (receipt.gasPrice ?? 0n);
}

const DECRYPT_TIMEOUT_MS = 10 * 60_000;

/**
 * Public decryption through the relayer (via the Hardhat plugin's relayer-sdk instance; call
 * `fhevm.initializeCLIApi()` once first). The relayer answers "not allowed for public decryption" until the
 * coprocessor has processed the tx, so poll with backoff from 2 s.
 */
export async function publicDecryptWithRetry(handles: string[]) {
  const start = Date.now();
  let delay = 2_000;
  let attempts = 0;
  for (;;) {
    attempts++;
    try {
      const res = await fhevm.publicDecrypt(handles);
      return { res, attempts, ms: Date.now() - start };
    } catch (e) {
      const msg = (e as Error).message?.split("\n")[0]?.slice(0, 140);
      if (Date.now() - start > DECRYPT_TIMEOUT_MS) {
        throw new Error(`publicDecrypt still failing after ${attempts} attempts: ${msg}`);
      }
      log(`    publicDecrypt try ${attempts} not ready (${msg}); retry in ${sec(delay)}`);
      await sleep(delay);
      delay = Math.min(Math.round(delay * 1.5), 15_000);
    }
  }
}

export function assertRealNetwork() {
  if (network.name === "hardhat" || network.name === "localhost") {
    throw new Error("This script is for a real network. Run with --network sepolia.");
  }
}
