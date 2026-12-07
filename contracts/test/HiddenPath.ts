import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { TransactionReceipt } from "ethers";
import { HiddenPathHarness, Tournament } from "../types";
import { GasRow, bit, events, has, mined, popcount, printGas, record, rejects, spinWheel } from "./helpers/jumble";

const ROUND_SECONDS = 120;
const ROWS = 5;
const MAX_ROUNDS = 10;

enum Phase {
  None,
  Picking,
  Revealing,
  Done,
}

type GameView = {
  phase: Phase;
  round: number;
  runners: number;
  bots: number;
  crossed: number;
  stepping: number;
  submitted: number;
  scanned: number;
  rows: number[];
};

/** FHE ops of a resolve (see HiddenPath._resolve): 2 + 6 per human + 15 per free bot after round 1. */
const resolveOps = (humans: number, bots: number) => 2 + 6 * humans + 15 * bots;
const PATH_OPS = 26;

describe("HiddenPath (Game 2, mock)", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let tournament: Tournament;
  let path: HiddenPathHarness;
  let pathAddress: string;
  const gasRows: GasRow[] = [];

  before(async function () {
    [deployer, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("HiddenPath mock tests only run in FHEVM mock mode");
      this.skip();
    }
    tournament = (await (await ethers.getContractFactory("Tournament")).connect(deployer).deploy()) as Tournament;
    path = (await (
      await ethers.getContractFactory("HiddenPathHarness")
    ).deploy(await tournament.getAddress(), ROUND_SECONDS)) as HiddenPathHarness;
    pathAddress = await path.getAddress();
    await mined(tournament.setModule(2, pathAddress));
  });

  after(function () {
    printGas("HiddenPath measurements", gasRows);
  });

  // ------------------------------------------------------------------ helpers

  async function game(roomId: bigint): Promise<GameView> {
    const g = await path.getGame(roomId);
    return {
      phase: Number(g.phase) as Phase,
      round: Number(g.round),
      runners: Number(g.runners),
      bots: Number(g.bots),
      crossed: Number(g.crossed),
      stepping: Number(g.stepping),
      submitted: Number(g.submitted),
      scanned: Number(g.scanned),
      rows: g.rows.map((r) => Number(r)),
    };
  }

  /** alice (seat 0) + 3 bots (seats 1..3), Game 2 round 1 open. */
  async function practice(): Promise<{ roomId: bigint; receipt: TransactionReceipt }> {
    const receipt = await mined(tournament.connect(alice).createPracticeRoom(2));
    return { roomId: await tournament.roomCount(), receipt };
  }

  async function encCol(signer: HardhatEthersSigner, col: number) {
    return fhevm.createEncryptedInput(pathAddress, signer.address).add8(col).encrypt();
  }

  async function step(roomId: bigint, signer: HardhatEthersSigner, col: number) {
    const e = await encCol(signer, col);
    return mined(path.connect(signer).step(roomId, e.handles[0], e.inputProof));
  }

  async function scan(roomId: bigint, signer: HardhatEthersSigner, row: number, col: number) {
    const e = await encCol(signer, col);
    return path.connect(signer).scan(roomId, row, e.handles[0], e.inputProof);
  }

  async function decryptPending(roomId: bigint) {
    const [nonce, open, handles] = await path.pendingReveal(roomId);
    expect(open).to.eq(true);
    expect(handles.length).to.eq(1); // one packed verdict per round
    const res = await fhevm.publicDecrypt([...handles]);
    const verdict = BigInt(res.clearValues[handles[0] as `0x${string}`] as bigint);
    return { nonce, handles, res, verdict, advanced: Number(verdict & 0xffn), rnd: verdict >> 8n };
  }

  async function finalize(roomId: bigint, sender = carol) {
    const before = await game(roomId);
    const d = await decryptPending(roomId);
    const receipt = await mined(
      path.connect(sender).finalize(roomId, d.nonce, d.res.abiEncodedClearValues, d.res.decryptionProof),
    );
    return { ...d, receipt, before };
  }

  async function forceBots(roomId: bigint, anchor: number, seats = [1, 2, 3]) {
    for (const s of seats) await mined(path.forceAnchor(roomId, s, anchor));
  }

  /** Debug-decrypts the path (mock only, bypasses the ACL). */
  async function bands(roomId: bigint): Promise<number[]> {
    const hs = await path.pathHandles(roomId);
    const out: number[] = [];
    for (const h of hs) out.push(Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, h)));
    return out;
  }

  // ------------------------------------------------------------------ tests

  it("draws a valid path: band starts in 0..6 (2 safe pillars per row), drift at most 2 per row", async function () {
    this.timeout(120_000);
    const seen = new Set<number>();
    for (let n = 0; n < 12; n++) {
      const { roomId, receipt } = await practice();
      record(gasRows, "createPracticeRoom(2) [path]", PATH_OPS, receipt);
      const b = await bands(roomId);
      for (let r = 0; r < ROWS; r++) {
        expect(b[r]).to.be.within(0, 6);
        seen.add(b[r]);
        if (r > 0) expect(Math.abs(b[r] - b[r - 1])).to.be.lessThanOrEqual(2);
      }
      const g = await game(roomId);
      expect(g.phase).to.eq(Phase.Picking);
      expect(g.round).to.eq(1);
      expect(g.runners).to.eq(0x0f);
      expect(g.stepping).to.eq(0x0f);
    }
    expect(seen.size).to.be.greaterThan(3);
  });

  it("checks steps on ciphertexts: band edges are safe, neighbours and off-board columns miss", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [2, 2, 2, 2, 2])); // columns 2 and 3 safe
    await forceBots(roomId, 7); // every bot steps on column 7: always a miss
    // [column, expected safe]
    const plan: [number, boolean][] = [
      [1, false],
      [2, true],
      [4, false],
      [3, true],
      [255, false],
      [8, false],
      [2, true],
    ];
    let row = 0;
    for (const [col, safe] of plan) {
      const r = await step(roomId, alice, col);
      record(gasRows, "step() [last human -> resolve, 3 bots]", resolveOps(1, 3), r);
      const f = await finalize(roomId);
      expect(has(f.advanced, 0), `column ${col}`).to.eq(safe);
      expect(f.advanced & 0x0e).to.eq(0); // bots missed
      expect(f.advanced & ~f.before.stepping & 0xff).to.eq(0);
      if (safe) row++;
      const g = await game(roomId);
      expect(g.rows[0]).to.eq(row);
      expect(g.rows.slice(1, 4)).to.deep.eq([0, 0, 0]);
      const revealed = events(path, f.receipt, "RoundRevealed")[0];
      expect(Number(revealed.args.advanced)).to.eq(f.advanced);
      record(gasRows, "finalize() [opens next round]", 0, f.receipt);
    }
    expect(row).to.eq(3);
  });

  it("keeps columns and the path private; the verdict is the only public handle", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [2, 3, 4, 5, 5]));
    await forceBots(roomId, 7);

    const e = await encCol(alice, 3);
    await expect(path.connect(alice).step(roomId, e.handles[0], e.inputProof))
      .to.emit(path, "Stepped")
      .withArgs(roomId, 1, 0, false);

    // Alice can decrypt her own column; nobody else can, and it is not publicly decryptable.
    const pick = await path.pickHandle(roomId, 0);
    expect(await fhevm.userDecryptEuint(FhevmType.euint8, pick, pathAddress, alice)).to.eq(3n);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, pick, pathAddress, bob))).to.eq(true);
    expect(await rejects(fhevm.publicDecrypt([pick]))).to.eq(true);

    // The path is neither user- nor publicly decryptable while the game runs.
    const hs = await path.pathHandles(roomId);
    for (const h of hs) {
      expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, h, pathAddress, alice))).to.eq(true);
      expect(await rejects(fhevm.publicDecrypt([h]))).to.eq(true);
    }

    // Her hint is hers alone too, and exists only once the round has resolved (it can't guide a re-step).
    const hint = await path.hintHandle(roomId, 0);
    expect(await fhevm.userDecryptEbool(hint, pathAddress, alice)).to.eq(false); // column 3 is not left of band 2
    expect(await rejects(fhevm.userDecryptEbool(hint, pathAddress, bob))).to.eq(true);
    expect(await rejects(fhevm.publicDecrypt([hint]))).to.eq(true);

    // The only queued handle is the packed verdict: low byte = advanced seats, nothing about columns.
    const d = await decryptPending(roomId);
    expect(d.advanced).to.eq(0x01);
    expect(d.handles[0]).to.not.eq(pick);
  });

  it("scan: once per game, any row not yet crossed, result decryptable by the scanner only", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [2, 2, 2, 2, 2]));
    await forceBots(roomId, 7);

    await expect(scan(roomId, alice, 5, 3))
      .to.be.revertedWithCustomError(path, "BadRow")
      .withArgs(5);
    await expect(scan(roomId, bob, 0, 3)).to.be.revertedWithCustomError(path, "NotActiveHuman");

    // Move alice to row 1 first, then scanning row 0 is refused.
    await step(roomId, alice, 3);
    await finalize(roomId);
    expect((await game(roomId)).rows[0]).to.eq(1);
    await expect(scan(roomId, alice, 0, 3))
      .to.be.revertedWithCustomError(path, "BadRow")
      .withArgs(0);

    const tx = await scan(roomId, alice, 3, 3);
    const receipt = await tx.wait();
    record(gasRows, "scan()", 2, receipt!);
    const ev = events(path, receipt!, "Scanned")[0];
    expect(Number(ev.args.seat)).to.eq(0);
    expect(Number(ev.args.row)).to.eq(3);
    const handle = await path.scanHandle(roomId, 0);
    expect(ev.args.result).to.eq(handle);
    expect(await fhevm.userDecryptEbool(handle, pathAddress, alice)).to.eq(true);
    expect(await rejects(fhevm.userDecryptEbool(handle, pathAddress, bob))).to.eq(true);
    expect(await rejects(fhevm.publicDecrypt([handle]))).to.eq(true);
    expect((await game(roomId)).scanned).to.eq(0x01);

    await expect(scan(roomId, alice, 2, 5))
      .to.be.revertedWithCustomError(path, "ScanUsed")
      .withArgs(roomId, 0);
  });

  it("scan reports a miss for an unsafe or off-board pillar", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [2, 2, 2, 2, 2]));
    await (await scan(roomId, alice, 0, 9)).wait();
    expect(await fhevm.userDecryptEbool(await path.scanHandle(roomId, 0), pathAddress, alice)).to.eq(false);
  });

  it("deadline: steps close, advance() draws a random column for the missing human; not before", async function () {
    const { roomId } = await practice();
    await expect(path.connect(carol).advance(roomId)).to.be.revertedWithCustomError(path, "DeadlineNotPassed");
    await time.increase(ROUND_SECONDS + Number(await path.FIRST_ROUND_GRACE()) + 1);
    const e = await encCol(alice, 3);
    await expect(path.connect(alice).step(roomId, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(
      path,
      "PickingClosed",
    );

    const receipt = await mined(path.connect(carol).advance(roomId));
    record(gasRows, "advance() [random column + resolve, 3 bots]", 1 + resolveOps(1, 3), receipt);
    const autos = events(path, receipt, "Stepped");
    expect(autos.length).to.eq(1);
    expect(Number(autos[0].args.seat)).to.eq(0);
    expect(autos[0].args.auto_).to.eq(true);
    expect((await game(roomId)).phase).to.eq(Phase.Revealing);
    await expect(path.advance(roomId)).to.be.revertedWithCustomError(path, "NotPicking");

    // The auto column is a real column (0..7) that only its player can read (their hint is about it).
    const pick = await path.pickHandle(roomId, 0);
    expect(Number(await fhevm.userDecryptEuint(FhevmType.euint8, pick, pathAddress, alice))).to.be.within(0, 7);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, pick, pathAddress, bob))).to.eq(true);
    expect(await rejects(fhevm.publicDecrypt([pick]))).to.eq(true);
    await finalize(roomId);
    expect((await game(roomId)).round).to.eq(2);
  });

  it("first 2 across advance; 4 crossing together go to the wheel; the path becomes public", async function () {
    const { roomId } = await practice();
    const forced: [number, number, number, number, number] = [2, 1, 3, 2, 4];
    await mined(path.forcePath(roomId, forced));
    let last;
    for (let r = 0; r < ROWS; r++) {
      // A forced bot steps on exactly that column: band+1 is the second safe pillar.
      await forceBots(roomId, forced[r] + 1);
      await step(roomId, alice, forced[r] + 1);
      last = await finalize(roomId);
      expect(last.advanced).to.eq(0x0f);
    }
    const f = last!;
    const g = await game(roomId);
    expect(g.rows.slice(0, 4)).to.deep.eq([5, 5, 5, 5]);
    expect(g.phase).to.eq(Phase.Done);

    const winners = spinWheel(0x0f, 2, f.rnd);
    const advancing = winners.reduce((m, s) => m | bit(s), 0);
    const spun = events(path, f.receipt, "WheelSpun")[0];
    expect(spun.args.winners.map((x: bigint) => Number(x))).to.deep.eq(winners);
    expect(g.crossed).to.eq(advancing);
    expect(Number(events(path, f.receipt, "GameOver")[0].args.advancing)).to.eq(advancing);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(advancing);
    expect(await tournament.stageOf(roomId)).to.eq(3n); // waits for the Game 3 module
    record(gasRows, "finalize() [game ends, path published]", 0, f.receipt);

    // Replay: the path is publicly decryptable now and matches.
    const published = events(path, f.receipt, "PathPublished")[0];
    const handles = [...published.args.bands] as string[];
    const res = await fhevm.publicDecrypt(handles);
    expect(handles.map((h) => Number(res.clearValues[h as `0x${string}`]))).to.deep.eq(forced);
  });

  it("one crosser, then a later crosser takes the last place (no wheel)", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [5, 5, 5, 5, 5])); // columns 5 and 6 safe
    // Bot 1 misses round 1, then walks the path from round 2 (forced onto column 6). Bots 2-3 always miss.
    for (let r = 0; r < ROWS; r++) {
      await forceBots(roomId, r === 0 ? 0 : 6, [1]);
      await forceBots(roomId, 0, [2, 3]);
      await step(roomId, alice, 6);
      if (r === ROWS - 1) await forceBots(roomId, 6, [1]); // round 6 resolves inside this finalize
      const f = await finalize(roomId);
      expect(f.advanced).to.eq(r === 0 ? 0x01 : 0x03);
    }
    let g = await game(roomId);
    expect(g.crossed).to.eq(0x01);
    expect(g.round).to.eq(6);
    expect(g.stepping).to.eq(0x0e); // alice no longer steps
    expect(g.phase).to.eq(Phase.Revealing); // bots-only round 6 resolved already
    await expect(step(roomId, alice, 6)).to.be.revertedWithCustomError(path, "NotPicking");

    const f = await finalize(roomId);
    expect(f.advanced).to.eq(0x02);
    g = await game(roomId);
    expect(g.phase).to.eq(Phase.Done);
    expect(g.crossed).to.eq(0x03);
    expect(events(path, f.receipt, "WheelSpun").length).to.eq(0);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x03);
  });

  it("round cap (10): the furthest runners take the places; a tie at the cut goes to the wheel", async function () {
    this.timeout(120_000);
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [5, 5, 5, 5, 5])); // columns 5 and 6 safe
    // Rounds 1-2: bots 1 and 2 are steered onto the path (forced onto column 6), bot 3 always misses.
    for (let r = 0; r < 2; r++) {
      await forceBots(roomId, 6, [1, 2]);
      await forceBots(roomId, 0, [3]);
      await step(roomId, alice, 6);
      const f = await finalize(roomId);
      expect(f.advanced).to.eq(0x07);
    }
    // From round 3 every bot misses (forced onto column 0 until told otherwise).
    await forceBots(roomId, 0);
    for (let r = 2; r < ROWS; r++) {
      await step(roomId, alice, 6);
      await finalize(roomId);
    }
    let g = await game(roomId);
    expect(g.crossed).to.eq(0x01);
    expect(g.rows.slice(0, 4)).to.deep.eq([5, 2, 2, 0]);

    // Rounds 6..10 are bots-only: each is opened and resolved inside the previous finalize.
    let f;
    while ((await game(roomId)).phase !== Phase.Done) {
      f = await finalize(roomId);
      g = await game(roomId);
      if (g.phase !== Phase.Done) {
        record(gasRows, "finalize() [opens + resolves a bots-only round, 3 bots]", resolveOps(0, 3), f.receipt);
      }
    }
    expect(g.round).to.eq(MAX_ROUNDS);
    expect(g.rows.slice(0, 4)).to.deep.eq([5, 2, 2, 0]);
    const winners = spinWheel(0x06, 1, f!.rnd);
    expect(events(path, f!.receipt, "WheelSpun")[0].args.candidates).to.eq(0x06n);
    const advancing = 0x01 | bit(winners[0]);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(advancing);
    expect(await tournament.stageOf(roomId)).to.eq(3n);
  });

  it("round cap with distinct rows: no wheel needed", async function () {
    this.timeout(120_000);
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [5, 5, 5, 5, 5]));
    await forceBots(roomId, 6, [1]);
    await forceBots(roomId, 0, [2, 3]);
    await step(roomId, alice, 0); // alice misses too
    let f = await finalize(roomId);
    expect(f.advanced).to.eq(0x02);
    await forceBots(roomId, 0);
    for (let r = 1; r < MAX_ROUNDS; r++) {
      await step(roomId, alice, r < 3 ? 6 : 0); // alice reaches row 2, then stalls
      f = await finalize(roomId);
    }
    const g = await game(roomId);
    expect(g.phase).to.eq(Phase.Done);
    expect(g.rows.slice(0, 4)).to.deep.eq([2, 1, 0, 0]);
    expect(events(path, f.receipt, "WheelSpun").length).to.eq(0);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x03);
  });

  it("the hint: after a miss only that player learns which side the path is on", async function () {
    const { roomId } = await practice();
    await mined(path.forcePath(roomId, [3, 3, 3, 3, 3])); // columns 3 and 4 safe
    await forceBots(roomId, 7);
    // [column, advanced, path is to the right]
    const plan: [number, boolean, boolean][] = [
      [1, false, true],
      [6, false, false],
      [2, false, true],
      [5, false, false],
      [9, false, false], // off the board reads as "to the left"
      [4, true, false],
    ];
    for (const [col, safe, right] of plan) {
      const rc = await step(roomId, alice, col);
      const hinted = events(path, rc, "Hinted");
      expect(hinted.length).to.eq(1); // humans only: bots get no handle anyone can read
      expect(Number(hinted[0].args.seat)).to.eq(0);
      const handle = hinted[0].args.hint as string;
      expect(handle).to.eq(await path.hintHandle(roomId, 0));
      expect(await fhevm.userDecryptEbool(handle, pathAddress, alice), `column ${col}`).to.eq(right);
      expect(await rejects(fhevm.userDecryptEbool(handle, pathAddress, bob))).to.eq(true);
      expect(await rejects(fhevm.publicDecrypt([handle]))).to.eq(true);
      expect(has((await finalize(roomId)).advanced, 0)).to.eq(safe);
    }
  });

  it("bots close in on the path after a miss and can't be stranded", async function () {
    this.timeout(120_000);
    const memory = async (roomId: bigint, seat: number) =>
      Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, await path.memoryHandle(roomId, seat)));

    // The path hugs the right edge (columns 6 and 7); every bot's first step lands on column 0.
    const far = await practice();
    await mined(path.forcePath(far.roomId, [6, 6, 6, 6, 6]));
    await forceBots(far.roomId, 0);
    await step(far.roomId, alice, 0);
    expect((await finalize(far.roomId)).advanced).to.eq(0);
    // A miss with the path to the right: each bot now means to try 2 columns further right.
    for (const s of [1, 2, 3]) {
      expect(await memory(far.roomId, s)).to.eq(2);
      await mined(path.setMemory(far.roomId, s, 2)); // same plan, free to choose again
    }
    // Free bots land within a column of their plan and move 2 towards the path after each miss, so from
    // column 2 the worst case reaches column 6 on the 6th try: round 7.
    for (let r = 2; r <= 7 && (await game(far.roomId)).phase !== Phase.Done; r++) {
      await step(far.roomId, alice, 0);
      await finalize(far.roomId);
    }
    const g = await game(far.roomId);
    if (g.phase !== Phase.Done) expect(Math.min(...g.rows.slice(1, 4))).to.be.greaterThan(0);
    else expect(Math.max(...g.rows.slice(1, 4))).to.eq(ROWS);

    // The other way: the path on the left edge (columns 0 and 1), a first step on column 7.
    const near = await practice();
    await mined(path.forcePath(near.roomId, [0, 0, 0, 0, 0]));
    await forceBots(near.roomId, 7);
    await step(near.roomId, alice, 7);
    expect((await finalize(near.roomId)).advanced).to.eq(0);
    for (const s of [1, 2, 3]) expect(await memory(near.roomId, s)).to.eq(5);

    // A pillar that holds becomes the plan for the next row.
    await forceBots(near.roomId, 1);
    await step(near.roomId, alice, 7);
    expect((await finalize(near.roomId)).advanced).to.eq(0x0e);
    for (const s of [1, 2, 3]) expect(await memory(near.roomId, s)).to.eq(1);
  });

  it("practice games with free-running bots always end with exactly 2 advancing (and measure gas)", async function () {
    this.timeout(300_000);
    for (let n = 0; n < 4; n++) {
      const { roomId } = await practice();
      const b = await bands(roomId); // alice plays perfectly in some games, badly in others
      const perfect = n % 2 === 0;
      for (let rounds = 0; rounds < 20; rounds++) {
        const g = await game(roomId);
        if (g.phase === Phase.Done) break;
        if (g.phase === Phase.Picking) {
          expect(has(g.stepping, 0)).to.eq(true);
          const col = perfect ? b[g.rows[0]] + 1 : 9; // 9 is off the board: always a miss
          const bots = popcount(g.stepping & 0x0e);
          record(
            gasRows,
            `step() [last human -> resolve, ${bots} bots]`,
            resolveOps(1, bots),
            await step(roomId, alice, col),
          );
          continue;
        }
        const f = await finalize(roomId);
        // Rows only move for revealed "advanced" bits.
        const after = await game(roomId);
        for (let i = 0; i < 4; i++) expect(after.rows[i] - f.before.rows[i]).to.eq(has(f.advanced, i) ? 1 : 0);
        if (perfect) expect(has(f.advanced, 0) || !has(f.before.stepping, 0)).to.eq(true);
        else expect(has(f.advanced, 0)).to.eq(false);
      }
      const g = await game(roomId);
      expect(g.phase).to.eq(Phase.Done);
      const alive = Number(await tournament.aliveOf(roomId));
      expect(popcount(alive)).to.eq(2);
      expect(await tournament.stageOf(roomId)).to.eq(3n);
    }
  });

  it("only the tournament can start a stage; outsiders and bots can't step", async function () {
    const { roomId } = await practice();
    await expect(path.connect(alice).onStageStart(roomId)).to.be.revertedWithCustomError(path, "NotTournament");
    await expect(step(roomId, carol, 3)).to.be.revertedWithCustomError(path, "NotActiveHuman");
    await expect(path.finalize(roomId, 1, "0x", "0x")).to.be.revertedWithCustomError(path, "NothingPending");
    const e = await encCol(alice, 3);
    await mined(path.connect(alice).step(roomId, e.handles[0], e.inputProof));
    await expect(path.finalize(roomId, 2, "0x", "0x")).to.be.revertedWithCustomError(path, "UnknownNonce");
    await expect(path.finalize(roomId, 1, "0x", "0x")).to.be.reverted; // bad KMS proof
  });
});
