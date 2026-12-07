import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { TransactionReceipt } from "ethers";
import { CoverDuelHarness, HiddenPathHarness, Tournament, TrapdoorFloorHarness } from "../types";
import { GasRow, bit, events, has, mined, printGas, record } from "./helpers/jumble";

const ROUND_SECONDS = 120;
const BREAK_ROUND = 5;
const ROUND_CAP = 8;
const HARD_CAP = 12;
const NO_COVER = 255;

enum Phase {
  None,
  Playing,
  Revealing,
  Done,
}

enum Ending {
  None,
  Knockout,
  Lives,
  SuddenDeath,
  Coin,
}

type DuelView = {
  phase: Phase;
  round: number;
  seats: number[];
  lives: number[];
  broken: number[];
  covers: number;
  sudden: boolean;
  submitted: number;
  champion: number;
};

type Move = [hide: number, shot: number];

// File name: this suite must run after HiddenPath.ts (mocha runs files alphabetically). Its tournaments publish
// forced paths, and a forced path is a trivial encryption whose handle is the same in every test, so running
// first would make HiddenPath's "the path is private" check see a handle that is already public.
describe("CoverDuel (Game 3, mock) + full tournament", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let tournament: Tournament;
  let floor: TrapdoorFloorHarness;
  let path: HiddenPathHarness;
  let duel: CoverDuelHarness;
  let duelAddress: string;
  const gasRows: GasRow[] = [];

  before(async function () {
    [deployer, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("CoverDuel mock tests only run in FHEVM mock mode");
      this.skip();
    }
    tournament = (await (await ethers.getContractFactory("Tournament")).connect(deployer).deploy()) as Tournament;
    const t = await tournament.getAddress();
    floor = (await (
      await ethers.getContractFactory("TrapdoorFloorHarness")
    ).deploy(t, ROUND_SECONDS)) as TrapdoorFloorHarness;
    path = (await (await ethers.getContractFactory("HiddenPathHarness")).deploy(t, ROUND_SECONDS)) as HiddenPathHarness;
    duel = (await (await ethers.getContractFactory("CoverDuelHarness")).deploy(t, ROUND_SECONDS)) as CoverDuelHarness;
    duelAddress = await duel.getAddress();
    await mined(tournament.setModule(1, await floor.getAddress()));
    await mined(tournament.setModule(2, await path.getAddress()));
    await mined(tournament.setModule(3, duelAddress));
  });

  after(function () {
    printGas("CoverDuel + hand-off measurements", gasRows);
  });

  // ------------------------------------------------------------------ helpers

  async function view(roomId: bigint): Promise<DuelView> {
    const g = await duel.getGame(roomId);
    return {
      phase: Number(g.phase) as Phase,
      round: Number(g.round),
      seats: g.seats.map((s) => Number(s)),
      lives: g.lives.map((s) => Number(s)),
      broken: g.broken.map((s) => Number(s)),
      covers: Number(g.covers),
      sudden: g.sudden,
      submitted: Number(g.submitted),
      champion: Number(g.champion),
    };
  }

  async function finalizeDuel(roomId: bigint, sender = carol) {
    const [nonce, open, handles] = await duel.pendingReveal(roomId);
    expect(open).to.eq(true);
    const res = await fhevm.publicDecrypt([...handles]);
    const vals = handles.map((h) => res.clearValues[h as `0x${string}`]);
    const receipt = await mined(
      duel.connect(sender).finalize(roomId, nonce, res.abiEncodedClearValues, res.decryptionProof),
    );
    const ev = events(duel, receipt, "RoundRevealed")[0];
    const shown = {
      hide0: Number(ev.args.hide0),
      shot0: Number(ev.args.shot0),
      hide1: Number(ev.args.hide1),
      shot1: Number(ev.args.shot1),
      lives: [Number(ev.args.lives0), Number(ev.args.lives1)],
    };
    return { nonce, handles, vals, receipt, shown };
  }

  /** alice (seat 0) vs a bot (seat 1), round 1 open. */
  async function practiceDuel(): Promise<bigint> {
    const receipt = await mined(tournament.connect(alice).createPracticeRoom(3));
    record(gasRows, "createPracticeRoom(3) [opens round 1]", 0, receipt);
    return tournament.roomCount();
  }

  async function seal(roomId: bigint, signer: HardhatEthersSigner, [hide, shot]: Move) {
    const e = await fhevm.createEncryptedInput(duelAddress, signer.address).add8(hide).add8(shot).encrypt();
    return mined(duel.connect(signer).move(roomId, e.handles[0], e.handles[1], e.inputProof));
  }

  /**
   * Lobby alice (seat 0) + bob (seat 1) + 6 bots, played through Game 1 (bots 4-7 fall) and Game 2 (alice and
   * bob cross together in round 5, bots never leave row 0) into Game 3, round 1 open.
   */
  async function twoHumanFinal(): Promise<bigint> {
    await mined(tournament.connect(alice).createRoom());
    const roomId = await tournament.roomCount();
    await mined(tournament.connect(bob).joinRoom(roomId));
    await mined(tournament.connect(alice).startRoom(roomId));

    // Game 1: trap the tiles of bots 4..7, humans pick safe free tiles.
    const g1 = await floor.getGame(roomId);
    const tiles = g1.tiles.map((x) => Number(x));
    let traps = 0;
    for (let i = 4; i < 8; i++) traps |= bit(tiles[i]);
    await mined(floor.forceFloor(roomId, traps >>> 0));
    const taken = Number(g1.botTiles) | traps;
    const free: number[] = [];
    for (let t = 0; t < 32 && free.length < 2; t++) if (!has(taken, t)) free.push(t);
    await mined(floor.connect(alice).pick(roomId, free[0]));
    await mined(floor.connect(bob).pick(roomId, free[1]));
    const [n1, , h1] = await floor.pendingReveal(roomId);
    const r1 = await fhevm.publicDecrypt([...h1]);
    const handoff = await mined(floor.finalize(roomId, n1, r1.abiEncodedClearValues, r1.decryptionProof));
    record(gasRows, "TrapdoorFloor.finalize() -> HiddenPath.onStageStart (2 bots)", 26, handoff);
    expect(await tournament.stageOf(roomId)).to.eq(2n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x0f);

    // Game 2: columns 5 and 6 safe; bots 2, 3 are forced onto column 0 (always a miss).
    await mined(path.forcePath(roomId, [5, 5, 5, 5, 5]));
    await mined(path.forceAnchor(roomId, 2, 0));
    await mined(path.forceAnchor(roomId, 3, 0));
    const pathAddress = await path.getAddress();
    for (let r = 0; r < 5; r++) {
      for (const s of [alice, bob]) {
        const e = await fhevm.createEncryptedInput(pathAddress, s.address).add8(6).encrypt();
        const rc = await mined(path.connect(s).step(roomId, e.handles[0], e.inputProof));
        const phase = Number((await path.getGame(roomId)).phase);
        if (s === alice)
          expect(phase).to.eq(1); // still Picking: waits for bob
        else record(gasRows, "HiddenPath.step() [last human -> resolve, 2 humans + 2 bots]", 2 + 12 + 30, rc);
      }
      const [n, , h] = await path.pendingReveal(roomId);
      const res = await fhevm.publicDecrypt([...h]);
      const rc = await mined(path.finalize(roomId, n, res.abiEncodedClearValues, res.decryptionProof));
      if (r === 4) record(gasRows, "HiddenPath.finalize() -> CoverDuel.onStageStart", 0, rc);
    }
    expect(await tournament.stageOf(roomId)).to.eq(3n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x03);

    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    expect(v.round).to.eq(1);
    expect(v.seats).to.deep.eq([0, 1]);
    expect(v.lives).to.deep.eq([3, 3]);
    expect(v.broken).to.deep.eq([NO_COVER, NO_COVER]);
    expect(v.covers).to.eq(3);
    return roomId;
  }

  /** Plays one two-human round (alice = finalist 0, bob = finalist 1) and returns the reveal. */
  async function playRound(roomId: bigint, a: Move, b: Move) {
    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    await seal(roomId, alice, a);
    expect((await view(roomId)).phase).to.eq(Phase.Playing); // waits for bob
    const rc = await seal(roomId, bob, b);
    record(gasRows, `move() [last human -> resolve${v.round === HARD_CAP ? ", coin round" : ""}]`, 4, rc);
    const f = await finalizeDuel(roomId);
    const n = v.covers;
    expect(f.shown.hide0).to.eq(a[0] % n);
    expect(f.shown.shot0).to.eq(a[1] % n);
    expect(f.shown.hide1).to.eq(b[0] % n);
    expect(f.shown.shot1).to.eq(b[1] % n);
    return { v, ...f };
  }

  // alice = finalist 0, bob = finalist 1. A finalist is hit when the other's shot equals their hide.
  const MISS: [Move, Move] = [
    [0, 1],
    [0, 1],
  ];
  const HIT_BOB: [Move, Move] = [
    [0, 1],
    [1, 1],
  ];
  const HIT_ALICE: [Move, Move] = [
    [1, 1],
    [0, 1],
  ];
  const HIT_BOTH: [Move, Move] = [
    [1, 1],
    [1, 1],
  ];

  async function expectChampion(roomId: bigint, receipt: TransactionReceipt, seat: number, ending: Ending) {
    const ev = events(duel, receipt, "Champion")[0];
    expect(Number(ev.args.seat)).to.eq(seat);
    expect(Number(ev.args.ending)).to.eq(ending);
    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Done);
    expect(v.champion).to.eq(seat);
    expect(await tournament.stageOf(roomId)).to.eq(4n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(bit(seat));
    expect(Number(events(tournament, receipt, "TournamentFinished")[0].args.winners)).to.eq(bit(seat));
  }

  // ------------------------------------------------------------------ rules

  it("hits cost a life, misses don't, and the third hit ends the tournament", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();

    let r = await playRound(roomId, ...MISS);
    expect(r.shown.lives).to.deep.eq([3, 3]);
    r = await playRound(roomId, ...HIT_BOB);
    expect(r.shown.lives).to.deep.eq([3, 2]);
    r = await playRound(roomId, ...HIT_ALICE);
    expect(r.shown.lives).to.deep.eq([2, 2]);
    r = await playRound(roomId, ...HIT_BOTH);
    expect(r.shown.lives).to.deep.eq([1, 1]);
    expect((await view(roomId)).round).to.eq(5);
    r = await playRound(roomId, ...HIT_BOB);
    expect(r.shown.lives).to.deep.eq([1, 0]);
    await expectChampion(roomId, r.receipt, 0, Ending.Knockout);
    await expect(seal(roomId, alice, [0, 0])).to.be.revertedWithCustomError(duel, "NotPlaying");
  });

  it("any sealed value is reduced to a standing cover: mod 3, then mod 2 once covers break", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();
    // 7 % 3 = 1, 200 % 3 = 2, 5 % 3 = 2, 3 % 3 = 0: alice's shot (2) finds bob (2).
    const r = await playRound(roomId, [7, 200], [5, 3]);
    expect(r.shown).to.deep.include({ hide0: 1, shot0: 2, hide1: 2, shot1: 0 });
    expect(r.shown.lives).to.deep.eq([3, 2]);

    for (let round = 2; round < BREAK_ROUND; round++) {
      expect((await view(roomId)).broken).to.deep.eq([NO_COVER, NO_COVER]);
      const f = await playRound(roomId, ...MISS);
      if (round === BREAK_ROUND - 1) {
        const open = events(duel, f.receipt, "RoundOpened")[0];
        expect(Number(open.args.round)).to.eq(BREAK_ROUND);
        expect(Number(open.args.covers)).to.eq(2);
        expect(Number(open.args.broken0)).to.be.lessThan(3);
        expect(Number(open.args.broken1)).to.be.lessThan(3);
      }
    }
    const v = await view(roomId);
    expect(v.round).to.eq(BREAK_ROUND);
    expect(v.covers).to.eq(2);
    for (const b of v.broken) expect(b).to.be.lessThan(3);
    // 7 % 2 = 1, 200 % 2 = 0, 5 % 2 = 1, 3 % 2 = 1: bob's shot (1) finds alice (1).
    const r5 = await playRound(roomId, [7, 200], [5, 3]);
    expect(r5.shown).to.deep.include({ hide0: 1, shot0: 0, hide1: 1, shot1: 1 });
    expect(r5.shown.lives).to.deep.eq([2, 2]);
    // The destroyed covers don't change afterwards.
    expect((await view(roomId)).broken).to.deep.eq(v.broken);
  });

  it("both lose their last life together: sudden death until exactly one is hit", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();
    await mined(duel.forceLives(roomId, 1, 1));
    let r = await playRound(roomId, ...HIT_BOTH);
    expect(r.shown.lives).to.deep.eq([0, 0]);
    let v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    expect(v.sudden).to.eq(true);
    expect(events(duel, r.receipt, "RoundOpened")[0].args.sudden).to.eq(true);

    r = await playRound(roomId, ...MISS); // nobody hit: play on
    r = await playRound(roomId, ...HIT_BOTH); // both hit: play on
    v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    expect(v.lives).to.deep.eq([0, 0]);
    r = await playRound(roomId, ...HIT_ALICE);
    await expectChampion(roomId, r.receipt, 1, Ending.SuddenDeath);
  });

  it("round cap (8): more lives wins", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();
    await mined(duel.forceRound(roomId, ROUND_CAP));
    await mined(duel.forceLives(roomId, 2, 3));
    const r = await playRound(roomId, ...MISS);
    await expectChampion(roomId, r.receipt, 1, Ending.Lives);
  });

  it("round cap (8): level lives go to sudden death, a knockout in round 8 still counts", async function () {
    this.timeout(120_000);
    let roomId = await twoHumanFinal();
    await mined(duel.forceRound(roomId, ROUND_CAP));
    await mined(duel.forceLives(roomId, 2, 2));
    let r = await playRound(roomId, ...HIT_BOTH);
    expect(r.shown.lives).to.deep.eq([1, 1]);
    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    expect(v.sudden).to.eq(true);
    expect(v.round).to.eq(ROUND_CAP + 1);
    r = await playRound(roomId, ...HIT_BOB);
    expect(r.shown.lives).to.deep.eq([1, 1]); // frozen in sudden death
    await expectChampion(roomId, r.receipt, 0, Ending.SuddenDeath);

    roomId = await twoHumanFinal();
    await mined(duel.forceRound(roomId, ROUND_CAP));
    await mined(duel.forceLives(roomId, 1, 3));
    r = await playRound(roomId, ...HIT_ALICE);
    await expectChampion(roomId, r.receipt, 1, Ending.Knockout);
  });

  for (const decisive of [false, true]) {
    const label = decisive ? "a decisive round wins without the coin" : "an encrypted coin decides";
    it(`hard stop (12): ${label}`, async function () {
      this.timeout(120_000);
      const roomId = await twoHumanFinal();
      await mined(duel.forceRound(roomId, HARD_CAP));
      await mined(duel.forceLives(roomId, 1, 1));
      await mined(duel.forceSudden(roomId, true));
      const r = await playRound(roomId, ...(decisive ? HIT_BOB : MISS));
      expect(r.handles.length).to.eq(5); // the coin rides in this round's batch
      if (decisive) {
        await expectChampion(roomId, r.receipt, 0, Ending.SuddenDeath);
      } else {
        const coin = r.vals[4] as boolean;
        await expectChampion(roomId, r.receipt, coin ? 0 : 1, Ending.Coin);
      }
    });
  }

  // ------------------------------------------------------------------ sealing, access, deadlines

  it("moves stay sealed until both are in; a move can be changed; outsiders can't move", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();
    await seal(roomId, alice, [2, 2]);
    expect((await view(roomId)).submitted).to.eq(1);
    const [, open] = await duel.pendingReveal(roomId);
    expect(open).to.eq(false); // nothing is decryptable while bob still thinks

    // Only alice can read her own sealed move.
    const [hideH, shotH] = await duel.moveHandles(roomId, 0);
    expect(Number(await fhevm.userDecryptEuint(FhevmType.euint8, hideH, duelAddress, alice))).to.eq(2);
    expect(Number(await fhevm.userDecryptEuint(FhevmType.euint8, shotH, duelAddress, alice))).to.eq(2);
    let leaked = false;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint8, hideH, duelAddress, bob);
      leaked = true;
    } catch {
      // expected: bob has no access
    }
    expect(leaked).to.eq(false);

    // Alice changes her mind; the later move counts.
    await seal(roomId, alice, [0, 1]);
    const c = await fhevm.createEncryptedInput(duelAddress, carol.address).add8(1).add8(1).encrypt();
    await expect(
      duel.connect(carol).move(roomId, c.handles[0], c.handles[1], c.inputProof),
    ).to.be.revertedWithCustomError(duel, "NotAFinalist");
    await seal(roomId, bob, [1, 2]);
    const f = await finalizeDuel(roomId);
    expect(f.shown).to.deep.include({ hide0: 0, shot0: 1, hide1: 1, shot1: 2 });
    expect(f.shown.lives).to.deep.eq([3, 2]);
    await expect(duel.connect(alice).onStageStart(roomId)).to.be.revertedWithCustomError(duel, "NotTournament");
  });

  it("deadline: moves close, advance() draws a random move for the missing human; not before", async function () {
    this.timeout(120_000);
    const roomId = await twoHumanFinal();
    await seal(roomId, alice, [2, 0]);
    await expect(duel.advance(roomId)).to.be.revertedWithCustomError(duel, "DeadlineNotPassed");
    await time.increase(ROUND_SECONDS + Number(await duel.FIRST_ROUND_GRACE()) + 1);
    await expect(seal(roomId, bob, [0, 0])).to.be.revertedWithCustomError(duel, "PlayingClosed");
    const rc = await mined(duel.connect(carol).advance(roomId));
    record(gasRows, "advance() [random move for one human + resolve]", 6, rc);
    const autos = events(duel, rc, "Sealed");
    expect(autos.length).to.eq(1);
    expect(Number(autos[0].args.seat)).to.eq(1);
    expect(autos[0].args.auto_).to.eq(true);
    expect((await view(roomId)).phase).to.eq(Phase.Revealing);
    await expect(duel.advance(roomId)).to.be.revertedWithCustomError(duel, "NotPlaying");
    const f = await finalizeDuel(roomId);
    expect(f.shown.hide0).to.eq(2); // alice's sealed move still counts
    expect(f.shown.shot0).to.eq(0);
    expect(f.shown.hide1).to.be.lessThan(3);
    expect(f.shown.shot1).to.be.lessThan(3);
    expect((await view(roomId)).round).to.eq(2);
    // The next round's window has no first-round extra.
    const deadline = Number(await tournament.deadlineOf(roomId));
    expect(deadline - (await time.latest())).to.be.lessThanOrEqual(ROUND_SECONDS);
  });

  // ------------------------------------------------------------------ end to end

  it("practice vs a bot plays to a champion; lives follow the public reveals", async function () {
    this.timeout(300_000);
    for (let n = 0; n < 6; n++) {
      const roomId = await practiceDuel();
      let lives = [3, 3];
      let sudden = false;
      let last: TransactionReceipt | undefined;
      for (let guard = 0; guard <= HARD_CAP; guard++) {
        const v = await view(roomId);
        if (v.phase === Phase.Done) break;
        expect(v.phase).to.eq(Phase.Playing);
        expect(v.lives).to.deep.eq(lives);
        expect(v.sudden).to.eq(sudden);
        const rc = await seal(roomId, alice, [(n + guard) % 3, guard % 3]);
        record(gasRows, "move() [human vs bot -> resolve]", 6, rc);
        const f = await finalizeDuel(roomId);
        for (const x of [f.shown.hide0, f.shown.shot0, f.shown.hide1, f.shown.shot1])
          expect(x).to.be.lessThan(v.covers);
        const hit0 = f.shown.shot1 === f.shown.hide0;
        const hit1 = f.shown.shot0 === f.shown.hide1;
        if (!sudden) lives = [lives[0] - (hit0 ? 1 : 0), lives[1] - (hit1 ? 1 : 0)];
        expect(f.shown.lives).to.deep.eq(lives);
        const bothOut = lives[0] === 0 && lives[1] === 0;
        const levelAtCap = v.round >= ROUND_CAP && lives[0] === lives[1];
        if (bothOut || levelAtCap) sudden = true;
        last = f.receipt;
      }
      expect((await view(roomId)).phase).to.eq(Phase.Done);
      const ev = events(duel, last!, "Champion")[0];
      expect([0, 1]).to.include(Number(ev.args.seat));
      expect(Number(ev.args.ending)).to.be.greaterThan(Ending.None);
      expect(await tournament.stageOf(roomId)).to.eq(4n);
    }
  });

  it("all humans fall in Game 1: Games 2 and 3 run bots-only to TournamentFinished", async function () {
    this.timeout(300_000);
    await mined(tournament.connect(alice).createPracticeRoom(1));
    const roomId = await tournament.roomCount();
    const g1 = await floor.getGame(roomId);
    const tiles = g1.tiles.map((x) => Number(x));
    let aliceTile = 0;
    while (has(Number(g1.botTiles), aliceTile)) aliceTile++;
    let traps = bit(aliceTile);
    for (let i = 1; i <= 3; i++) traps |= bit(tiles[i]);
    await mined(floor.forceFloor(roomId, traps >>> 0));
    await mined(floor.connect(alice).pick(roomId, aliceTile));
    const [n1, , h1] = await floor.pendingReveal(roomId);
    const r1 = await fhevm.publicDecrypt([...h1]);
    const handoff = await mined(floor.finalize(roomId, n1, r1.abiEncodedClearValues, r1.decryptionProof));
    // Game 1 ends (4 bots) -> Game 2 path + a bots-only round 1 resolve (11 ops a bot), all in one tx.
    record(gasRows, "TrapdoorFloor.finalize() -> HiddenPath start + bots-only round 1", 26 + 2 + 44, handoff);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0xf0);
    expect(await tournament.stageOf(roomId)).to.eq(2n);

    let finished: TransactionReceipt | undefined;
    for (let guard = 0; guard < 40 && !finished; guard++) {
      const stage = Number(await tournament.stageOf(roomId));
      const mod = stage === 2 ? path : duel;
      const [nonce, open, handles] = await mod.pendingReveal(roomId);
      expect(open, `stage ${stage} should have a pending reveal`).to.eq(true);
      const res = await fhevm.publicDecrypt([...handles]);
      const rc = await mined(mod.finalize(roomId, nonce, res.abiEncodedClearValues, res.decryptionProof));
      if (stage === 2 && Number(await tournament.stageOf(roomId)) === 2) {
        const bots = Number((await path.getGame(roomId)).stepping);
        const n = bots.toString(2).split("1").length - 1;
        record(gasRows, `HiddenPath.finalize() [opens + resolves bots-only, ${n} bots]`, 2 + 15 * n, rc);
      }
      if (stage === 3 && Number(await tournament.stageOf(roomId)) === 3) {
        record(gasRows, "CoverDuel.finalize() [opens + resolves bot vs bot]", 8, rc);
      }
      if (events(tournament, rc, "TournamentFinished").length > 0) finished = rc;
    }
    expect(finished).to.not.eq(undefined);
    const winners = Number(events(tournament, finished!, "TournamentFinished")[0].args.winners);
    expect([0x10, 0x20, 0x40, 0x80]).to.include(winners);
    expect(await tournament.stageOf(roomId)).to.eq(4n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(winners);
  });
});
