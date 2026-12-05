import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { ContractTransactionResponse, TransactionReceipt } from "ethers";
import { Tournament, TrapdoorFloorHarness } from "../types";

const ROUND_SECONDS = 120;
const NO_TILE = 255;
const HCU_TX_LIMIT = 20_000_000;
const HCU_DEPTH_LIMIT = 5_000_000;
const TX_GAS_CAP = 16_777_216n;

enum Phase {
  None,
  Picking,
  Revealing,
  Done,
}

type GameView = {
  phase: Phase;
  round: number;
  alive: number;
  bots: number;
  picked: number;
  holes: number;
  botTiles: number;
  tiles: number[];
};

type GasRow = { fn: string; fheOps: number; gasUsed: bigint; globalHCU: number; maxHCUDepth: number };
const gasRows: GasRow[] = [];

const popcount = (x: number) =>
  x
    .toString(2)
    .split("")
    .filter((c) => c === "1").length;
const bit = (i: number) => 1 << i;
const has = (mask: number, i: number) => ((mask >>> i) & 1) === 1;

/** Number of FHE ops `_openRound` performs for a given round (see TrapdoorFloor.sol). */
const openOps = (round: number) => (round === 1 ? 5 : round < 3 ? 6 : 4);

async function mined(txPromise: Promise<ContractTransactionResponse>): Promise<TransactionReceipt> {
  const tx = await txPromise;
  const receipt = await tx.wait();
  if (!receipt) throw new Error("no receipt");
  return receipt;
}

function record(fn: string, fheOps: number, receipt: TransactionReceipt) {
  const hcu = fhevm.computeTransactionHCU(receipt);
  gasRows.push({ fn, fheOps, gasUsed: receipt.gasUsed, globalHCU: hcu.globalHCU, maxHCUDepth: hcu.maxHCUDepth });
  expect(hcu.globalHCU).to.be.lessThanOrEqual(HCU_TX_LIMIT);
  expect(hcu.maxHCUDepth).to.be.lessThanOrEqual(HCU_DEPTH_LIMIT);
  expect(receipt.gasUsed < TX_GAS_CAP).to.eq(true);
}

/** Replicates TrapdoorFloor._spinWheel. */
function spinWheel(fallers: number, places: number, rnd: bigint): number[] {
  const wheel: number[] = [];
  for (let i = 0; i < 8; i++) if (has(fallers, i)) wheel.push(i);
  const winners: number[] = [];
  for (let k = 0; k < places; k++) {
    const idx = Number((rnd >> BigInt(8 * k)) & 0xffn) % wheel.length;
    winners.push(wheel[idx]);
    wheel.splice(idx, 1);
  }
  return winners;
}

describe("Tournament + TrapdoorFloor (mock)", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let tournament: Tournament;
  let floor: TrapdoorFloorHarness;
  let floorAddress: string;

  before(async function () {
    [deployer, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("TrapdoorFloor mock tests only run in FHEVM mock mode");
      this.skip();
    }
    tournament = (await (await ethers.getContractFactory("Tournament")).connect(deployer).deploy()) as Tournament;
    floor = (await (
      await ethers.getContractFactory("TrapdoorFloorHarness")
    ).deploy(await tournament.getAddress(), ROUND_SECONDS)) as TrapdoorFloorHarness;
    floorAddress = await floor.getAddress();
    await mined(tournament.setModule(1, floorAddress));
  });

  after(function () {
    if (gasRows.length === 0) return;
    // Worst case per function label.
    const worst = new Map<string, GasRow>();
    for (const r of gasRows) {
      const w = worst.get(r.fn);
      if (!w || r.gasUsed > w.gasUsed) worst.set(r.fn, r);
    }
    const fmt = (v: number | bigint) => v.toLocaleString("en-US");
    const out = ["", "TrapdoorFloor measurements (MOCK MODE, worst case seen per label)", ""];
    out.push(
      [
        "tx".padEnd(48),
        "FHE ops".padStart(7),
        "gasUsed".padStart(11),
        "globalHCU".padStart(10),
        "maxHCUDepth".padStart(11),
      ].join(" | "),
    );
    for (const r of worst.values()) {
      out.push(
        [
          r.fn.padEnd(48),
          String(r.fheOps).padStart(7),
          fmt(r.gasUsed).padStart(11),
          fmt(r.globalHCU).padStart(10),
          fmt(r.maxHCUDepth).padStart(11),
        ].join(" | "),
      );
    }
    console.log(out.map((l) => "      " + l).join("\n"));
  });

  // ------------------------------------------------------------------ helpers

  async function game(roomId: bigint): Promise<GameView> {
    const g = await floor.getGame(roomId);
    return {
      phase: Number(g.phase) as Phase,
      round: Number(g.round),
      alive: Number(g.alive),
      bots: Number(g.bots),
      picked: Number(g.picked),
      holes: Number(g.holes),
      botTiles: Number(g.botTiles),
      tiles: g.tiles.map((t) => Number(t)),
    };
  }

  async function practiceRoom(player = alice): Promise<{ roomId: bigint; receipt: TransactionReceipt }> {
    const receipt = await mined(tournament.connect(player).createPracticeRoom(1));
    return { roomId: await tournament.roomCount(), receipt };
  }

  /** alice (seat 0) + bob (seat 1) + 6 bots. */
  async function twoHumanRoom(): Promise<bigint> {
    await mined(tournament.connect(alice).createRoom());
    const roomId = await tournament.roomCount();
    await mined(tournament.connect(bob).joinRoom(roomId));
    await mined(tournament.connect(alice).startRoom(roomId));
    return roomId;
  }

  /** First tile that is neither a hole nor a bot tile (optionally skipping some). */
  function freeTile(g: GameView, skip = 0): number {
    for (let t = 0; t < 32; t++) {
      if (has(g.holes | g.botTiles | skip, t)) continue;
      return t;
    }
    throw new Error("no free tile");
  }

  function checkBots(g: GameView) {
    const seen = new Set<number>();
    for (let i = 0; i < 8; i++) {
      if (!has(g.alive & g.bots, i)) continue;
      const t = g.tiles[i];
      expect(t).to.be.lessThan(32);
      expect(has(g.holes, t), `bot ${i} on hole ${t}`).to.eq(false);
      expect(seen.has(t), `bots share tile ${t}`).to.eq(false);
      seen.add(t);
      expect(has(g.botTiles, t)).to.eq(true);
    }
    expect(popcount(g.botTiles)).to.eq(seen.size);
  }

  async function decryptPending(roomId: bigint) {
    const [nonce, open, handles] = await floor.pendingReveal(roomId);
    expect(open).to.eq(true);
    const res = await fhevm.publicDecrypt([...handles]);
    const traps = BigInt(res.clearValues[handles[0] as `0x${string}`] as bigint);
    const wheel = BigInt(res.clearValues[handles[1] as `0x${string}`] as bigint);
    return { nonce, handles, res, traps: Number(traps), wheel };
  }

  async function finalizeRound(roomId: bigint, sender = carol) {
    const before = await game(roomId);
    const d = await decryptPending(roomId);
    const receipt = await mined(
      floor.connect(sender).finalize(roomId, d.nonce, d.res.abiEncodedClearValues, d.res.decryptionProof),
    );
    const after = await game(roomId);
    return { ...d, receipt, before, after };
  }

  // ------------------------------------------------------------------ tests

  it("solo player vs 7 bots runs to exactly 4 advancing (and measures gas)", async function () {
    this.timeout(300_000);
    // Several games, to see every branch (continue / exact 4 / wheel; human alive / bots only).
    for (let gameNo = 0; gameNo < 6; gameNo++) {
      const { roomId, receipt } = await practiceRoom();
      record("createPracticeRoom(1) [incl. round-1 open]", openOps(1), receipt);
      expect(await tournament.stageOf(roomId)).to.eq(1n);

      let rounds = 0;
      for (;;) {
        const g = await game(roomId);
        if (g.phase === Phase.Done) break;
        if (g.phase === Phase.Picking) {
          checkBots(g);
          expect(has(g.alive, 0)).to.eq(true); // a bot-only round never waits in Picking
          const r = await mined(floor.connect(alice).pick(roomId, freeTile(g)));
          record("pick() [last human -> resolve]", 2, r);
          continue;
        }
        expect(g.phase).to.eq(Phase.Revealing);
        const f = await finalizeRound(roomId);
        rounds++;
        const fell = f.before.alive & ~f.after.alive;
        // Holes = exactly the trap bits found under occupied tiles.
        expect(f.after.holes).to.eq((f.before.holes | f.traps) >>> 0);
        if (f.after.phase === Phase.Done) {
          record("finalize() [game ends]", 0, f.receipt);
        } else {
          const humanAlive = has(f.after.alive, 0);
          const ops = openOps(f.after.round) + (humanAlive ? 0 : 2);
          record(
            `finalize() [opens round ${Math.min(f.after.round, 3)}${f.after.round >= 3 ? "+" : ""}${humanAlive ? "" : ", bots-only resolve"}]`,
            ops,
            f.receipt,
          );
          expect(fell & f.after.alive).to.eq(0);
        }
        expect(rounds).to.be.lessThan(30);
      }

      const g = await game(roomId);
      const alive = Number(await tournament.aliveOf(roomId));
      expect(popcount(alive)).to.eq(4);
      expect(g.alive).to.eq(alive);
      expect(await tournament.stageOf(roomId)).to.eq(2n); // waiting for the Game 2 module
      const room = await tournament.getRoom(roomId);
      expect(room.stageStarted).to.eq(false);
    }
  });

  it("overshoot: everyone falls, the wheel picks 4 of the 8 fallers", async function () {
    const { roomId } = await practiceRoom();
    await mined(floor.forceFloor(roomId, 0xffffffff));
    const g = await game(roomId);
    await mined(floor.connect(alice).pick(roomId, freeTile(g)));
    const f = await finalizeRound(roomId);

    const expected = spinWheel(0xff, 4, f.wheel);
    const mask = expected.reduce((m, s) => m | bit(s), 0);
    const spun = f.receipt.logs
      .map((l) => {
        try {
          return floor.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .find((e) => e?.name === "WheelSpun");
    expect(spun).to.not.eq(undefined);
    expect(spun!.args.winners.map((x: bigint) => Number(x))).to.deep.eq(expected);
    expect(Number(spun!.args.fallers)).to.eq(0xff);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(mask);
    expect(f.after.phase).to.eq(Phase.Done);
    expect(await tournament.stageOf(roomId)).to.eq(2n);
  });

  it("overshoot: 2 survivors, the wheel fills the 2 empty places from the 6 fallers", async function () {
    const { roomId } = await practiceRoom();
    const g = await game(roomId);
    const humanTile = freeTile(g);
    // Trap the tiles of seats 0..5 (seat 0 = alice's planned pick); seats 6 and 7 survive.
    let traps = bit(humanTile);
    for (let i = 1; i <= 5; i++) traps |= bit(g.tiles[i]);
    await mined(floor.forceFloor(roomId, traps >>> 0));
    await mined(floor.connect(alice).pick(roomId, humanTile));
    const f = await finalizeRound(roomId);

    expect(f.traps).to.eq(traps >>> 0);
    const winners = spinWheel(0x3f, 2, f.wheel);
    const advancing = winners.reduce((m, s) => m | bit(s), 0xc0);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(advancing);
    expect(popcount(advancing)).to.eq(4);
    expect(f.after.phase).to.eq(Phase.Done);
  });

  it("exactly 4 survivors ends the game with no wheel", async function () {
    const { roomId } = await practiceRoom();
    const g = await game(roomId);
    const humanTile = freeTile(g);
    let traps = 0;
    for (let i = 4; i < 8; i++) traps |= bit(g.tiles[i]);
    await mined(floor.forceFloor(roomId, traps >>> 0));
    await mined(floor.connect(alice).pick(roomId, humanTile));
    const d = await decryptPending(roomId);
    await expect(floor.finalize(roomId, d.nonce, d.res.abiEncodedClearValues, d.res.decryptionProof))
      .to.emit(floor, "GameOver")
      .withArgs(roomId, 0x0f)
      .and.to.not.emit(floor, "WheelSpun");
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x0f);
  });

  it("holes persist, can't be picked, and bots never stand on them", async function () {
    const roomId = await twoHumanRoom();
    let g = await game(roomId);
    expect(g.bots).to.eq(0xfc);
    const tA = freeTile(g);
    const tB = freeTile(g, bit(tA));
    await mined(floor.forceFloor(roomId, bit(tA)));
    await mined(floor.connect(alice).pick(roomId, tA));
    await mined(floor.connect(bob).pick(roomId, tB)); // last human -> resolve
    const f = await finalizeRound(roomId);
    expect(f.traps).to.eq(bit(tA));
    expect(f.after.alive).to.eq(0xfe); // alice fell
    expect(has(f.after.holes, tA)).to.eq(true);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0xfe);

    // Round 2: the hole is still there and rejected; the fallen player can't pick.
    g = await game(roomId);
    expect(g.round).to.eq(2);
    checkBots(g);
    await expect(floor.connect(bob).pick(roomId, tA)).to.be.revertedWithCustomError(floor, "TileIsHole").withArgs(tA);
    await expect(floor.connect(alice).pick(roomId, freeTile(g))).to.be.revertedWithCustomError(floor, "NotAliveHuman");

    // A few more rounds with a safe floor: the hole never closes and bots keep off it.
    for (let r = 0; r < 3; r++) {
      await mined(floor.forceFloor(roomId, bit(tA)));
      await mined(floor.connect(bob).pick(roomId, freeTile(g)));
      const fr = await finalizeRound(roomId);
      expect(has(fr.after.holes, tA)).to.eq(true);
      g = fr.after;
      checkBots(g);
      expect(g.alive).to.eq(0xfe);
    }
  });

  it("humans can share a tile (and its fate); bots never share and humans can't take a bot tile", async function () {
    const roomId = await twoHumanRoom();
    let g = await game(roomId);
    checkBots(g);
    const botSeat = 2;
    await expect(floor.connect(bob).pick(roomId, g.tiles[botSeat]))
      .to.be.revertedWithCustomError(floor, "TileHasBot")
      .withArgs(g.tiles[botSeat]);
    await expect(floor.connect(bob).pick(roomId, 32)).to.be.revertedWithCustomError(floor, "BadTile");

    // Round 1: both on one safe tile -> both survive.
    const t1 = freeTile(g);
    await mined(floor.forceFloor(roomId, 0));
    await mined(floor.connect(alice).pick(roomId, t1));
    await expect(floor.connect(bob).pick(roomId, t1)).to.emit(floor, "RoundResolved");
    let f = await finalizeRound(roomId);
    expect(f.after.alive).to.eq(0xff);
    expect(f.after.round).to.eq(2);
    g = f.after;
    checkBots(g);

    // Round 2: both on one trapdoor -> both fall.
    const t2 = freeTile(g);
    await mined(floor.forceFloor(roomId, bit(t2)));
    await mined(floor.connect(alice).pick(roomId, t2));
    await mined(floor.connect(bob).pick(roomId, t2));
    f = await finalizeRound(roomId);
    expect(f.traps).to.eq(bit(t2));
    expect(f.before.alive & ~f.after.alive).to.eq(0x03);
    expect(popcount(f.after.alive)).to.eq(6);
  });

  it("a human can change their pick until the round resolves", async function () {
    const roomId = await twoHumanRoom();
    const g = await game(roomId);
    const a = freeTile(g);
    const b = freeTile(g, bit(a));
    await mined(floor.connect(alice).pick(roomId, a));
    await mined(floor.connect(alice).pick(roomId, b));
    expect((await game(roomId)).tiles[0]).to.eq(b);
    expect((await game(roomId)).phase).to.eq(Phase.Picking);
  });

  it("after the deadline, advance() auto-picks for missing humans; not before", async function () {
    const roomId = await twoHumanRoom();
    const g = await game(roomId);
    await mined(floor.connect(alice).pick(roomId, freeTile(g)));
    await expect(floor.connect(carol).advance(roomId)).to.be.revertedWithCustomError(floor, "DeadlineNotPassed");

    await time.increase(ROUND_SECONDS + Number(await floor.FIRST_ROUND_GRACE()) + 1);
    await expect(floor.connect(bob).pick(roomId, freeTile(g))).to.be.revertedWithCustomError(floor, "PickingClosed");

    const tx = floor.connect(carol).advance(roomId);
    await expect(tx).to.emit(floor, "RoundResolved");
    const receipt = await mined(tx);
    record("advance() [auto-pick + resolve]", 2, receipt);
    const autoPicks = receipt.logs
      .map((l) => {
        try {
          return floor.interface.parseLog(l);
        } catch {
          return null;
        }
      })
      .filter((e) => e?.name === "Picked");
    expect(autoPicks.length).to.eq(1);
    expect(Number(autoPicks[0]!.args.seat)).to.eq(1);
    expect(autoPicks[0]!.args.auto_).to.eq(true);

    const after = await game(roomId);
    expect(after.phase).to.eq(Phase.Revealing);
    const t = after.tiles[1];
    expect(t).to.not.eq(NO_TILE);
    expect(has(after.holes | after.botTiles, t)).to.eq(false);
    await expect(floor.advance(roomId)).to.be.revertedWithCustomError(floor, "NotPicking");
  });

  it("duplicate, stale and forged finalize calls are rejected", async function () {
    const { roomId } = await practiceRoom();
    await expect(floor.finalize(roomId, 1, "0x", "0x")).to.be.revertedWithCustomError(floor, "NothingPending");
    await mined(floor.forceFloor(roomId, 0)); // nobody falls: the game goes on to round 2
    let g = await game(roomId);
    await mined(floor.connect(alice).pick(roomId, freeTile(g)));
    const first = await decryptPending(roomId);
    expect(first.nonce).to.eq(1n);

    // Tampered cleartexts fail the KMS signature check.
    const tampered = ethers.AbiCoder.defaultAbiCoder().encode(["uint32", "uint32"], [0xffffffff, first.wheel]);
    await expect(floor.finalize(roomId, first.nonce, tampered, first.res.decryptionProof)).to.be.reverted;
    await expect(floor.finalize(roomId, 2, first.res.abiEncodedClearValues, first.res.decryptionProof))
      .to.be.revertedWithCustomError(floor, "UnknownNonce")
      .withArgs(roomId, 1, 2);

    await mined(
      floor.connect(bob).finalize(roomId, first.nonce, first.res.abiEncodedClearValues, first.res.decryptionProof),
    );
    // Second browser submits the same result: cheap revert.
    await expect(
      floor.connect(carol).finalize(roomId, first.nonce, first.res.abiEncodedClearValues, first.res.decryptionProof),
    )
      .to.be.revertedWithCustomError(floor, "AlreadyFinalized")
      .withArgs(roomId, first.nonce);

    // Next round: the old proof can't be replayed under the new nonce, nor the old nonce reused.
    g = await game(roomId);
    expect(g.round).to.eq(2);
    await mined(floor.connect(alice).pick(roomId, freeTile(g)));
    const second = await decryptPending(roomId);
    expect(second.nonce).to.eq(2n);
    await expect(floor.finalize(roomId, second.nonce, first.res.abiEncodedClearValues, first.res.decryptionProof)).to.be
      .reverted;
    await expect(floor.finalize(roomId, first.nonce, first.res.abiEncodedClearValues, first.res.decryptionProof))
      .to.be.revertedWithCustomError(floor, "AlreadyFinalized")
      .withArgs(roomId, first.nonce);
    await mined(floor.finalize(roomId, second.nonce, second.res.abiEncodedClearValues, second.res.decryptionProof));
  });

  it("only the current stage's module can report, set alive or set deadlines", async function () {
    const { roomId } = await practiceRoom();
    await expect(tournament.connect(alice).reportAdvance(roomId, 0x0f))
      .to.be.revertedWithCustomError(tournament, "NotStageModule")
      .withArgs(alice.address);
    await expect(tournament.connect(alice).setAlive(roomId, 0x01)).to.be.revertedWithCustomError(
      tournament,
      "NotStageModule",
    );
    await expect(tournament.connect(alice).setDeadline(roomId, 1)).to.be.revertedWithCustomError(
      tournament,
      "NotStageModule",
    );
    await expect(tournament.connect(alice).setModule(1, alice.address)).to.be.revertedWithCustomError(
      tournament,
      "NotAdmin",
    );
    await expect(floor.connect(alice).onStageStart(roomId)).to.be.revertedWithCustomError(floor, "NotTournament");

    // A registered module for another stage is still not this room's module.
    await mined(tournament.setModule(2, bob.address));
    await expect(tournament.connect(bob).reportAdvance(roomId, 0x0f)).to.be.revertedWithCustomError(
      tournament,
      "NotStageModule",
    );
  });

  it("lobby: seats, start fills bots, outsiders can't pick, nobody can decrypt the floor", async function () {
    await mined(tournament.connect(alice).createRoom());
    const roomId = await tournament.roomCount();
    await mined(tournament.connect(bob).joinRoom(roomId));
    await expect(tournament.connect(bob).joinRoom(roomId)).to.be.revertedWithCustomError(tournament, "AlreadySeated");
    await expect(tournament.connect(bob).startRoom(roomId)).to.be.revertedWithCustomError(tournament, "NotHost");
    await mined(tournament.connect(alice).startRoom(roomId));
    await expect(tournament.connect(carol).joinRoom(roomId)).to.be.revertedWithCustomError(tournament, "NotInLobby");

    const room = await tournament.getRoom(roomId);
    expect(Number(room.stage)).to.eq(1);
    expect(Number(room.botMask)).to.eq(0xfc);
    expect(Number(room.alive)).to.eq(0xff);
    expect(room.players[0]).to.eq(alice.address);
    expect(room.players[1]).to.eq(bob.address);
    expect(room.deadline).to.be.greaterThan(0n);

    const g = await game(roomId);
    await expect(floor.connect(carol).pick(roomId, freeTile(g))).to.be.revertedWithCustomError(floor, "NotAliveHuman");

    const handle = await floor.floorHandle(roomId);
    let decrypted = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint32, handle, floorAddress, alice);
      decrypted = true;
    } catch {
      // expected: no seat is granted the floor
    }
    expect(decrypted).to.eq(false);
  });
});
