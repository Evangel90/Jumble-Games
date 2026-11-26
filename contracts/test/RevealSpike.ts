import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";
import { RevealSpike, RevealSpike__factory } from "../types";

// Sepolia/Ethereum per-transaction gas cap (EIP-7825).
const TX_GAS_CAP = 16_777_216;
const HCU_TX_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;

type Row = { fn: string; fheOps: number; gasUsed: bigint; globalHCU: number; maxHCUDepth: number };

async function deployFixture() {
  const factory = (await ethers.getContractFactory("RevealSpike")) as RevealSpike__factory;
  const spike = (await factory.deploy()) as RevealSpike;
  return { spike, spikeAddress: await spike.getAddress() };
}

async function mined(txPromise: Promise<ContractTransactionResponse>): Promise<TransactionReceipt> {
  const tx = await txPromise;
  const receipt = await tx.wait();
  if (!receipt) throw new Error("no receipt");
  return receipt;
}

describe("RevealSpike (mock)", function () {
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let spike: RevealSpike;

  before(async function () {
    const signers = await ethers.getSigners();
    alice = signers[1];
    bob = signers[2];
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("RevealSpike mock tests only run in FHEVM mock mode");
      this.skip();
    }
    ({ spike } = await deployFixture());
  });

  async function rollAndDecrypt() {
    await mined(spike.connect(alice).roll());
    const n = await spike.nonce();
    const handles = await spike.getPendingHandles();
    expect(handles.length).to.eq(9);
    const res = await fhevm.publicDecrypt([...handles]);
    return { n, handles, res };
  }

  it("roll -> publicDecrypt -> finalize stores the revealed values", async function () {
    const { n, handles, res } = await rollAndDecrypt();
    expect(n).to.eq(1n);

    const expected = handles.map((h) => BigInt(res.clearValues[h as `0x${string}`] as bigint));
    for (let i = 0; i < 8; i++) expect(expected[i] < 32n).to.eq(true);

    // Anyone (bob) may finalize.
    await expect(spike.connect(bob).finalize(n, res.abiEncodedClearValues, res.decryptionProof))
      .to.emit(spike, "Revealed")
      .withArgs(n, expected);

    expect(await spike.finalized()).to.eq(true);
    const picks = await spike.getRevealedPicks();
    expect(picks.map((p) => BigInt(p))).to.deep.eq(expected.slice(0, 8));
    expect(await spike.revealedPriority()).to.eq(expected[8]);
  });

  it("second finalize with the same nonce reverts (replay guard)", async function () {
    const { n, res } = await rollAndDecrypt();
    await mined(spike.finalize(n, res.abiEncodedClearValues, res.decryptionProof));
    await expect(spike.finalize(n, res.abiEncodedClearValues, res.decryptionProof))
      .to.be.revertedWithCustomError(spike, "AlreadyFinalized")
      .withArgs(n);
  });

  it("stale or future nonce reverts", async function () {
    const first = await rollAndDecrypt();
    const second = await rollAndDecrypt();
    expect(second.n).to.eq(2n);
    // Old proof + old nonce for a superseded roll.
    await expect(spike.finalize(first.n, first.res.abiEncodedClearValues, first.res.decryptionProof))
      .to.be.revertedWithCustomError(spike, "WrongNonce")
      .withArgs(2n, 1n);
    // Old proof replayed under the new nonce: handles differ, so the proof fails.
    await expect(spike.finalize(second.n, first.res.abiEncodedClearValues, first.res.decryptionProof)).to.be.reverted;
  });

  it("finalize before any roll reverts", async function () {
    await expect(spike.finalize(0, "0x", "0x")).to.be.revertedWithCustomError(spike, "NothingPending");
  });

  it("tampered cleartexts revert", async function () {
    const { n, handles, res } = await rollAndDecrypt();
    const values = handles.map((h) => BigInt(res.clearValues[h as `0x${string}`] as bigint));
    values[0] = (values[0] + 1n) % 32n;
    const tampered = ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint8", "uint8", "uint8", "uint8", "uint8", "uint8", "uint8", "uint8", "uint32"],
      values,
    );
    expect(tampered).to.not.eq(res.abiEncodedClearValues);
    await expect(spike.finalize(n, tampered, res.decryptionProof)).to.be.reverted;
    // The genuine values still go through afterwards.
    await mined(spike.finalize(n, res.abiEncodedClearValues, res.decryptionProof));
    expect(await spike.finalized()).to.eq(true);
  });

  it("measures HCU and gas for roll(), stress(n) and stressWide(n)", async function () {
    this.timeout(300_000);
    const rows: Row[] = [];
    const reverts: string[] = [];

    const measure = async (fn: string, fheOps: number, send: () => Promise<ContractTransactionResponse>) => {
      try {
        const receipt = await mined(send());
        const hcu = fhevm.computeTransactionHCU(receipt);
        rows.push({ fn, fheOps, gasUsed: receipt.gasUsed, globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth });
        expect(hcu.globalHCU).to.be.lessThanOrEqual(HCU_TX_LIMIT);
        expect(hcu.maxHCUDepth).to.be.lessThanOrEqual(HCU_DEPTH_LIMIT);
        return true;
      } catch (e) {
        const msg = (e as Error).message;
        const m = /custom error '([^']+)'/.exec(msg) ?? /(exceeds[^\n]{0,80})/.exec(msg);
        reverts.push(`${fn}: REVERTED (${m ? m[1] : msg.split("\n")[0].slice(0, 120)})`);
        return false;
      }
    };

    await measure("roll()", 9, () => spike.roll());

    const handles = await spike.getPendingHandles();
    const res = await fhevm.publicDecrypt([...handles]);
    const nonce = await spike.nonce();
    await measure("finalize() [9 values]", 0, () =>
      spike.finalize(nonce, res.abiEncodedClearValues, res.decryptionProof),
    );

    // stress = fully dependent chain; stressWide = same ops over 8 independent lanes (Game 1 shape).
    for (const n of [10, 40, 80, 100]) {
      await measure(`stress(${n})`, n + 2, () => spike.stress(n));
    }
    for (const n of [10, 40, 80, 100]) {
      await measure(`stressWide(${n})`, n + 2, () => spike.stressWide(n));
    }

    // Longest fully dependent chain that fits under the 5M HCU depth limit.
    let lo = 10;
    let hi = 100;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      try {
        await mined(spike.stress(mid));
        lo = mid;
      } catch {
        hi = mid - 1;
      }
    }

    const fmt = (v: number | bigint) => v.toLocaleString("en-US");
    const out: string[] = [];
    out.push("", "RevealSpike measurements (MOCK MODE)");
    out.push("NOTE: gasUsed comes from the plugin's mock host contracts and may differ from real Sepolia gas.");
    out.push("      HCU uses the protocol's per-op price table and should match Sepolia closely.", "");
    out.push(
      [
        "function".padEnd(22),
        "FHE ops".padStart(7),
        "gasUsed".padStart(11),
        "gas/op".padStart(8),
        "globalHCU".padStart(10),
        "maxHCUDepth".padStart(11),
        "flags",
      ].join(" | "),
    );
    for (const r of rows) {
      const perOp = r.fheOps > 0 ? fmt(r.gasUsed / BigInt(r.fheOps)) : "-";
      const flags = [
        r.gasUsed > BigInt(TX_GAS_CAP) ? "GAS>16.7M-CAP" : "",
        r.maxHCUDepth > HCU_DEPTH_LIMIT ? "DEPTH>5M" : "",
      ]
        .filter(Boolean)
        .join(" ");
      out.push(
        [
          r.fn.padEnd(22),
          String(r.fheOps).padStart(7),
          fmt(r.gasUsed).padStart(11),
          perOp.padStart(8),
          fmt(r.globalHCU).padStart(10),
          fmt(r.maxHCUDepth).padStart(11),
          flags || "ok",
        ].join(" | "),
      );
    }
    for (const r of reverts) out.push(r);
    const w10 = rows.find((r) => r.fn === "stressWide(10)");
    const w100 = rows.find((r) => r.fn === "stressWide(100)");
    if (w10 && w100) {
      out.push("");
      out.push(`marginal gas/op  (stressWide(100) - stressWide(10)) / 90 = ${fmt((w100.gasUsed - w10.gasUsed) / 90n)}`);
      out.push(
        `marginal HCU/op  (stressWide(100) - stressWide(10)) / 90 = ${fmt(Math.round((w100.globalHCU - w10.globalHCU) / 90))}`,
      );
    }
    out.push(`longest dependent stress(n) chain under the 5M HCU depth limit: n = ${lo}`, "");
    console.log(out.map((l) => "      " + l).join("\n"));
  });
});
