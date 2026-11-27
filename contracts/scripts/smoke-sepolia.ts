/**
 * Real-network smoke test of the deployed tournament (contracts/deployments/sepolia.json).
 *
 *   npm run smoke:sepolia       (= hardhat run scripts/smoke-sepolia.ts --network sepolia)
 *
 * Env (optional):
 *   SMOKE_GAMES   comma list of sections to run, in order (default "1,3,2")
 *                 1 = createPracticeRoom(1), play Game 1 until it ends (or until the deployer falls and the
 *                     bots-only rounds resolve), 3 = one Marbles Duel round, 2 = one Hidden Path round.
 *   SMOKE_BUDGET_ETH  stop when this much ETH has been spent (default 0.02)
 *
 * Every step logs send->mined, mined->decrypt-ready, finalize time and gas.
 */
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BaseContract, ContractTransactionResponse, LogDescription, TransactionReceipt } from "ethers";
import type { HiddenPath, MarblesDuel, Tournament, TrapdoorFloor } from "../types";
import { HiddenPath__factory, MarblesDuel__factory, Tournament__factory, TrapdoorFloor__factory } from "../types";
import { assertRealNetwork, fees, log, paid, publicDecryptWithRetry, sec, sleep, waitReceipt } from "./lib/sepolia";

const GAMES = (process.env.SMOKE_GAMES ?? "1,3,2").split(",").map((s) => Number(s.trim()));
const BUDGET = ethers.parseEther(process.env.SMOKE_BUDGET_ETH ?? "0.02");
const DEPLOYER_SEAT = 0;
const MAX_STEPS = 40;

type Row = { label: string; sendToMined?: number; gas?: bigint; decryptReady?: number; tries?: number; finalize?: number; finGas?: bigint };
const rows: Row[] = [];
let spent = 0n;

class BudgetExceeded extends Error {}

function charge(rc: TransactionReceipt) {
  spent += paid(rc);
  if (spent > BUDGET) throw new BudgetExceeded(`spent ${ethers.formatEther(spent)} ETH > budget`);
}

function events(c: BaseContract, rc: TransactionReceipt, name: string): LogDescription[] {
  const out: LogDescription[] = [];
  const addr = (c.target as string).toLowerCase();
  for (const l of rc.logs) {
    if (l.address.toLowerCase() !== addr) continue;
    try {
      const e = c.interface.parseLog(l);
      if (e && e.name === name) out.push(e);
    } catch {
      // not ours
    }
  }
  return out;
}

/** Sends a tx and measures send->mined. */
async function send(label: string, fn: () => Promise<ContractTransactionResponse>) {
  const tx = await fn();
  const tSent = Date.now();
  log(`${label}: sent ${tx.hash}`);
  const rc = await waitReceipt(tx);
  const ms = Date.now() - tSent;
  charge(rc);
  log(`${label}: mined block ${rc.blockNumber} in ${sec(ms)}, gas ${rc.gasUsed}`);
  return { rc, ms };
}

/** Reads state as of (at least) `block`, retrying while the load-balanced RPC lags behind. */
async function at<T>(block: number, read: (o: { blockTag: number }) => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await read({ blockTag: block });
    } catch (e) {
      if (i >= 8) throw e;
      await sleep(1500);
    }
  }
}

type RevealModule = TrapdoorFloor | HiddenPath | MarblesDuel;

/**
 * The public-decryption leg: handles from the RevealQueued event in `rc` -> relayer publicDecrypt -> finalize.
 * Returns the finalize receipt (or undefined if `rc` queued nothing).
 */
async function revealAndFinalize(mod: RevealModule, roomId: bigint, rc: TransactionReceipt, row: Row) {
  const q = events(mod, rc, "RevealQueued").find((e) => e.args[0] === roomId);
  if (!q) return undefined;
  const nonce = q.args[1] as bigint;
  const handles = [...(q.args[2] as string[])];
  const tMined = Date.now();
  const { res, attempts } = await publicDecryptWithRetry(handles);
  row.decryptReady = Date.now() - tMined;
  row.tries = attempts;
  const clear = handles.map((h) => String(res.clearValues[h as `0x${string}`]));
  log(`  reveal #${nonce}: decrypted [${clear.join(", ")}] after ${sec(row.decryptReady)} (${attempts} tries)`);

  const tFin = Date.now();
  const tx = await mod.finalize(roomId, nonce, res.abiEncodedClearValues, res.decryptionProof, await fees());
  const frc = await waitReceipt(tx);
  charge(frc);
  row.finalize = Date.now() - tFin;
  row.finGas = frc.gasUsed;
  log(`  finalize #${nonce}: block ${frc.blockNumber} in ${sec(row.finalize)}, gas ${frc.gasUsed}`);
  return frc;
}

async function newPracticeRoom(t: Tournament, stage: number) {
  const { rc, ms } = await send(`createPracticeRoom(${stage})`, async () => t.createPracticeRoom(stage, await fees()));
  const roomId = events(t, rc, "RoomCreated")[0].args[0] as bigint;
  log(`  room ${roomId}`);
  return { rc, ms, roomId };
}

/** Waits until the chain's latest block timestamp is past `deadline`. */
async function waitPast(deadline: bigint) {
  for (;;) {
    const b = await ethers.provider.getBlock("latest");
    if (b && BigInt(b.timestamp) > deadline) return;
    await sleep(4000);
  }
}

const bits = (m: number) => [...Array(8).keys()].filter((i) => (m >> i) & 1).join(",") || "-";

// ------------------------------------------------------------------ Game 1

async function game1(t: Tournament, floor: TrapdoorFloor, me: string) {
  log("=== Game 1: Trapdoor Floor, practice room (you vs 7 bots) ===");
  const created = await newPracticeRoom(t, 1);
  const roomId = created.roomId;
  rows.push({ label: "G1 createPracticeRoom(1)", sendToMined: created.ms, gas: created.rc.gasUsed });
  let last = created.rc;

  for (let step = 0; step < MAX_STEPS; step++) {
    const stage = Number(await at(last.blockNumber, (o) => t.stageOf(roomId, o)));
    const g = await at(last.blockNumber, (o) => floor.getGame(roomId, o));
    const phase = Number(g.phase);
    const alive = Number(g.alive);
    if (stage !== 1 || phase === 3) {
      log(`Game 1 over: stage now ${stage}, alive seats ${bits(Number(await t.aliveOf(roomId)))}`);
      break;
    }
    if (phase === 2) {
      // Revealing with nothing queued in `last` (should not happen; resume from pendingReveal).
      throw new Error("Revealing but last receipt queued nothing");
    }
    // Picking. The deployer is the only human; if it fell, bots-only rounds resolve inside finalize.
    if (((alive >> DEPLOYER_SEAT) & 1) === 0) throw new Error("Picking while deployer is out (bots should auto-resolve)");
    const holes = Number(g.holes);
    const botTiles = Number(g.botTiles);
    const free = [...Array(32).keys()].filter((i) => (((holes | botTiles) >>> i) & 1) === 0);
    const tile = free[Math.floor(Math.random() * free.length)];
    const round = Number(g.round);
    log(`G1 round ${round}: alive ${bits(alive)}, holes ${holes.toString(2).padStart(32, "0")}, bot tiles ${g.tiles.filter((_, i) => i !== DEPLOYER_SEAT && (alive >> i) & 1).join(",")}; picking ${tile}`);

    const row: Row = { label: `G1 r${round} pick (resolve + queue)` };
    let picked;
    try {
      picked = await send(`pick(${roomId}, ${tile})`, async () => floor.pick(roomId, tile, await fees()));
    } catch (e) {
      if (e instanceof BudgetExceeded) throw e;
      log(`  pick failed (${(e as Error).message.split("\n")[0].slice(0, 120)}); falling back to advance() after the deadline`);
      await waitPast(await t.deadlineOf(roomId));
      row.label = `G1 r${round} advance (auto-pick + resolve)`;
      picked = await send(`advance(${roomId})`, async () => floor.advance(roomId, await fees()));
    }
    row.sendToMined = picked.ms;
    row.gas = picked.rc.gasUsed;
    rows.push(row);

    // finalize; keep finalizing while bots-only rounds open + resolve inside finalize.
    let rc: TransactionReceipt = picked.rc;
    let r = row;
    for (;;) {
      const frc = await revealAndFinalize(floor, roomId, rc, r);
      if (!frc) break;
      for (const e of events(floor, frc, "RoundRevealed")) {
        log(`  round ${e.args.round}: fell ${bits(Number(e.args.fell))}, survivors ${bits(Number(e.args.survivors))}`);
      }
      for (const e of events(floor, frc, "WheelSpun")) log(`  wheel: fallers ${bits(Number(e.args.fallers))} -> winners ${[...e.args.winners].join(",")}`);
      for (const e of events(floor, frc, "GameOver")) log(`  GameOver: advancing ${bits(Number(e.args.advancing))}`);
      for (const e of events(t, frc, "StageStarted")) log(`  Tournament StageStarted stage ${e.args.stage} alive ${bits(Number(e.args.alive))}`);
      for (const e of events(t, frc, "TournamentFinished")) log(`  TournamentFinished winners ${bits(Number(e.args.winners))}`);
      rc = frc;
      // A bots-only round was opened and resolved in this finalize: its reveal is queued in the same receipt.
      const requeued = events(floor, frc, "RevealQueued").length > 0;
      if (!requeued) break;
      r = { label: `G1 bots-only round (opened+resolved in finalize)`, gas: undefined };
      rows.push(r);
    }
    last = rc;
  }
  return roomId;
}

// ------------------------------------------------------------------ Game 3

async function game3(t: Tournament, duel: MarblesDuel, me: string) {
  log("=== Game 3: Marbles Duel, practice room (you vs 1 bot), one round ===");
  const created = await newPracticeRoom(t, 3);
  const roomId = created.roomId;
  const startRow: Row = { label: "G3 createPracticeRoom(3) (coin queued)", sendToMined: created.ms, gas: created.rc.gasUsed };
  rows.push(startRow);
  const coinRc = await revealAndFinalize(duel, roomId, created.rc, startRow);
  if (!coinRc) throw new Error("no coin reveal queued");
  for (const e of events(duel, coinRc, "CoinFlipped")) log(`  first hider seat ${e.args.firstHiderSeat}`);

  const g = await at(coinRc.blockNumber, (o) => duel.getGame(roomId, o));
  const hider = Number(g.hiderSeat);
  log(`G3 round ${g.round}: hider seat ${hider}, guesser seat ${g.guesserSeat}`);
  const duelAddr = await duel.getAddress();
  const row: Row = { label: "" };
  const tEnc = Date.now();
  let sent;
  if (hider === DEPLOYER_SEAT) {
    const amount = 3;
    const enc = await fhevm.createEncryptedInput(duelAddr, me).add8(amount).encrypt();
    log(`  encrypt(euint8 ${amount}) in ${sec(Date.now() - tEnc)}`);
    row.label = "G3 hide (encrypted euint8) -> resolve";
    sent = await send(`hide(${roomId}, enc ${amount})`, async () => duel.hide(roomId, enc.handles[0], enc.inputProof, await fees()));
  } else {
    const odd = true;
    const enc = await fhevm.createEncryptedInput(duelAddr, me).addBool(odd).encrypt();
    log(`  encrypt(ebool ${odd}) in ${sec(Date.now() - tEnc)}`);
    row.label = "G3 guess (encrypted ebool) -> resolve";
    sent = await send(`guess(${roomId}, enc odd=${odd})`, async () => duel.guess(roomId, enc.handles[0], enc.inputProof, await fees()));
  }
  row.sendToMined = sent.ms;
  row.gas = sent.rc.gasUsed;
  rows.push(row);
  const frc = await revealAndFinalize(duel, roomId, sent.rc, row);
  if (frc) {
    for (const e of events(duel, frc, "RoundRevealed")) log(`  round ${e.args.round}: right=${e.args.right} flag=${e.args.flag}`);
    for (const e of events(duel, frc, "RoundOpened")) log(`  next round ${e.args.round} opened (hider ${e.args.hiderSeat})`);
    // Private read of the deployer's own pouch (user decryption; no tx).
    try {
      const gg = await at(frc.blockNumber, (o) => duel.getGame(roomId, o));
      const idx = Number(gg.seats[0]) === DEPLOYER_SEAT ? 0 : 1;
      const h = await at(frc.blockNumber, (o) => duel.pouchHandle(roomId, idx, o));
      const [signer] = await ethers.getSigners();
      const tU = Date.now();
      const pouch = await fhevm.userDecryptEuint(FhevmType.euint8, h, duelAddr, signer);
      log(`  userDecrypt own pouch = ${pouch} (${sec(Date.now() - tU)})`);
    } catch (e) {
      log(`  userDecrypt own pouch failed: ${(e as Error).message.split("\n")[0].slice(0, 160)}`);
    }
  }
}

// ------------------------------------------------------------------ Game 2

async function game2(t: Tournament, path: HiddenPath, me: string) {
  log("=== Game 2: Hidden Path, practice room (you vs 3 bots), one round ===");
  const created = await newPracticeRoom(t, 2);
  const roomId = created.roomId;
  rows.push({ label: "G2 createPracticeRoom(2) (path drawn)", sendToMined: created.ms, gas: created.rc.gasUsed });
  const pathAddr = await path.getAddress();
  const col = 3;
  const tEnc = Date.now();
  const enc = await fhevm.createEncryptedInput(pathAddr, me).add8(col).encrypt();
  log(`  encrypt(euint8 ${col}) in ${sec(Date.now() - tEnc)}`);
  const row: Row = { label: "G2 step (encrypted euint8) -> resolve" };
  const sent = await send(`step(${roomId}, enc ${col})`, async () => path.step(roomId, enc.handles[0], enc.inputProof, await fees()));
  row.sendToMined = sent.ms;
  row.gas = sent.rc.gasUsed;
  rows.push(row);
  const frc = await revealAndFinalize(path, roomId, sent.rc, row);
  if (frc) {
    for (const e of events(path, frc, "RoundRevealed")) {
      log(`  round ${e.args.round}: advanced ${bits(Number(e.args.advanced))}, rows [${[...e.args.rows].join(",")}]`);
    }
    for (const e of events(path, frc, "RoundOpened")) log(`  round ${e.args.round} opened`);
  }
}

// ------------------------------------------------------------------ main

async function main() {
  assertRealNetwork();
  const dep = JSON.parse(readFileSync(resolve(__dirname, "../deployments/sepolia.json"), "utf8"));
  const [signer] = await ethers.getSigners();
  const me = signer.address;
  const bal0 = await ethers.provider.getBalance(me);
  log(`deployer ${me} balance ${ethers.formatEther(bal0)} ETH; budget ${ethers.formatEther(BUDGET)} ETH; sections ${GAMES.join(",")}`);

  const t = Tournament__factory.connect(dep.contracts.Tournament.address, signer);
  const floor = TrapdoorFloor__factory.connect(dep.contracts.TrapdoorFloor.address, signer);
  const path = HiddenPath__factory.connect(dep.contracts.HiddenPath.address, signer);
  const duel = MarblesDuel__factory.connect(dep.contracts.MarblesDuel.address, signer);

  const tInit = Date.now();
  await fhevm.initializeCLIApi();
  log(`FHEVM CLI API (relayer-sdk) ready in ${sec(Date.now() - tInit)}`);

  try {
    for (const g of GAMES) {
      try {
        if (g === 1) await game1(t, floor, me);
        else if (g === 2) await game2(t, path, me);
        else if (g === 3) await game3(t, duel, me);
      } catch (e) {
        if (e instanceof BudgetExceeded) throw e;
        log(`section ${g} FAILED: ${(e as Error).stack?.split("\n").slice(0, 4).join(" | ")}`);
      }
    }
  } catch (e) {
    log(`STOPPED: ${(e as Error).message}`);
  }

  const bal1 = await ethers.provider.getBalance(me);
  console.log("\n================ SEPOLIA SMOKE SUMMARY ================");
  console.log("step | send->mined | gas | mined->decrypt (tries) | finalize | finalize gas");
  for (const r of rows) {
    console.log(
      [
        r.label.padEnd(48),
        (r.sendToMined !== undefined ? sec(r.sendToMined) : "-").padStart(7),
        (r.gas?.toString() ?? "-").padStart(9),
        (r.decryptReady !== undefined ? `${sec(r.decryptReady)} (${r.tries})` : "-").padStart(12),
        (r.finalize !== undefined ? sec(r.finalize) : "-").padStart(7),
        (r.finGas?.toString() ?? "-").padStart(9),
      ].join(" | "),
    );
  }
  console.log(`spent (receipts) ${ethers.formatEther(spent)} ETH; balance delta ${ethers.formatEther(bal0 - bal1)} ETH`);
  console.log("=======================================================\n");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
