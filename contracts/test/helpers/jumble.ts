import { expect } from "chai";
import { fhevm } from "hardhat";
import type { BaseContract, ContractTransactionResponse, LogDescription, TransactionReceipt } from "ethers";

// Shared helpers for the Game 2 / Game 3 mock tests (Game 1's test file keeps its own copies).

export const HCU_TX_LIMIT = 20_000_000;
export const HCU_DEPTH_LIMIT = 5_000_000;
export const TX_GAS_CAP = 16_777_216n;

export type GasRow = { fn: string; fheOps: number; gasUsed: bigint; globalHCU: number; maxHCUDepth: number };

export const bit = (i: number) => 1 << i;
export const has = (mask: number, i: number) => ((mask >>> i) & 1) === 1;
export const popcount = (x: number) =>
  x
    .toString(2)
    .split("")
    .filter((c) => c === "1").length;

export async function mined(txPromise: Promise<ContractTransactionResponse>): Promise<TransactionReceipt> {
  const tx = await txPromise;
  const receipt = await tx.wait();
  if (!receipt) throw new Error("no receipt");
  return receipt;
}

/** Records gas/HCU for a tx and checks the per-tx limits. */
export function record(rows: GasRow[], fn: string, fheOps: number, receipt: TransactionReceipt) {
  const hcu = fhevm.computeTransactionHCU(receipt);
  rows.push({ fn, fheOps, gasUsed: receipt.gasUsed, globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth });
  expect(hcu.globalHCU).to.be.lessThanOrEqual(HCU_TX_LIMIT);
  expect(hcu.maxHCUDepth).to.be.lessThanOrEqual(HCU_DEPTH_LIMIT);
  expect(receipt.gasUsed < TX_GAS_CAP).to.eq(true);
}

export function printGas(title: string, rows: GasRow[]) {
  if (rows.length === 0) return;
  const worst = new Map<string, GasRow>();
  for (const r of rows) {
    const w = worst.get(r.fn);
    if (!w || r.gasUsed > w.gasUsed) worst.set(r.fn, r);
  }
  const fmt = (v: number | bigint) => v.toLocaleString("en-US");
  const out = ["", `${title} (MOCK MODE, worst case seen per label)`, ""];
  out.push(
    [
      "tx".padEnd(60),
      "FHE ops".padStart(7),
      "gasUsed".padStart(11),
      "globalHCU".padStart(10),
      "maxHCUDepth".padStart(11),
    ].join(" | "),
  );
  for (const r of worst.values()) {
    out.push(
      [
        r.fn.padEnd(60),
        String(r.fheOps).padStart(7),
        fmt(r.gasUsed).padStart(11),
        fmt(r.globalHCU).padStart(10),
        fmt(r.maxHCUDepth).padStart(11),
      ].join(" | "),
    );
  }
  console.log(out.map((l) => "      " + l).join("\n"));
}

/** Replicates the on-chain wheel (TrapdoorFloor / HiddenPath `_spinWheel`). */
export function spinWheel(candidates: number, places: number, rnd: bigint): number[] {
  const wheel: number[] = [];
  for (let i = 0; i < 8; i++) if (has(candidates, i)) wheel.push(i);
  const winners: number[] = [];
  for (let k = 0; k < places; k++) {
    const idx = Number((rnd >> BigInt(8 * k)) & 0xffn) % wheel.length;
    winners.push(wheel[idx]);
    wheel.splice(idx, 1);
  }
  return winners;
}

export function events(contract: BaseContract, receipt: TransactionReceipt, name: string): LogDescription[] {
  const out: LogDescription[] = [];
  for (const l of receipt.logs) {
    try {
      const e = contract.interface.parseLog(l);
      if (e && e.name === name) out.push(e);
    } catch {
      // other contract
    }
  }
  return out;
}

/** True if the call rejects (used for ACL / public-decryption denial checks). */
export async function rejects(p: Promise<unknown>): Promise<boolean> {
  try {
    await p;
    return false;
  } catch {
    return true;
  }
}
