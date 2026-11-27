import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import type { TransactionReceipt } from "ethers";
import { HiddenPathHarness, MarblesDuelHarness, Tournament, TrapdoorFloorHarness } from "../types";
import { GasRow, bit, events, has, mined, printGas, record, rejects } from "./helpers/jumble";

const ROUND_SECONDS = 120;
const MAX_ROUNDS = 6;

enum Phase {
  None,
  Coin,
  Playing,
  Revealing,
  Done,
}

type DuelView = {
  phase: Phase;
  round: number;
  seats: number[];
  hiderSeat: number;
  guesserSeat: number;
  submitted: number;
  champion: number;
};

/** FHE ops of a Game 3 resolve (MarblesDuel._resolve): 3 + (bot call ? 1 : 0) + 3 + 6 + 2. */
const resolveOps = (botGuesser: boolean) => 14 + (botGuesser ? 1 : 0);

describe("MarblesDuel (Game 3, mock) + full tournament", function () {
  let deployer: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let carol: HardhatEthersSigner;
  let tournament: Tournament;
  let floor: TrapdoorFloorHarness;
  let path: HiddenPathHarness;
  let duel: MarblesDuelHarness;
  let duelAddress: string;
  const gasRows: GasRow[] = [];

  before(async function () {
    [deployer, alice, bob, carol] = await ethers.getSigners();
  });

  beforeEach(async function () {
    if (!fhevm.isMock) {
      console.warn("MarblesDuel mock tests only run in FHEVM mock mode");
      this.skip();
    }
    tournament = (await (await ethers.getContractFactory("Tournament")).connect(deployer).deploy()) as Tournament;
    const t = await tournament.getAddress();
    floor = (await (
      await ethers.getContractFactory("TrapdoorFloorHarness")
    ).deploy(t, ROUND_SECONDS)) as TrapdoorFloorHarness;
    path = (await (await ethers.getContractFactory("HiddenPathHarness")).deploy(t, ROUND_SECONDS)) as HiddenPathHarness;
    duel = (await (
      await ethers.getContractFactory("MarblesDuelHarness")
    ).deploy(t, ROUND_SECONDS)) as MarblesDuelHarness;
    duelAddress = await duel.getAddress();
    await mined(tournament.setModule(1, await floor.getAddress()));
    await mined(tournament.setModule(2, await path.getAddress()));
    await mined(tournament.setModule(3, duelAddress));
  });

  after(function () {
    printGas("MarblesDuel + hand-off measurements", gasRows);
  });

  // ------------------------------------------------------------------ helpers

  async function view(roomId: bigint): Promise<DuelView> {
    const g = await duel.getGame(roomId);
    return {
      phase: Number(g.phase) as Phase,
      round: Number(g.round),
      seats: g.seats.map((s) => Number(s)),
      hiderSeat: Number(g.hiderSeat),
      guesserSeat: Number(g.guesserSeat),
      submitted: Number(g.submitted),
      champion: Number(g.champion),
    };
  }

  async function finalizeDuel(roomId: bigint, sender = carol) {
    const [nonce, open, handles] = await duel.pendingReveal(roomId);
    expect(open).to.eq(true);
    const res = await fhevm.publicDecrypt([...handles]);
    const vals = handles.map((h) => res.clearValues[h as `0x${string}`] as boolean);
    const receipt = await mined(
      duel.connect(sender).finalize(roomId, nonce, res.abiEncodedClearValues, res.decryptionProof),
    );
    return { nonce, handles, vals, receipt };
  }

  /** alice (seat 0) vs bot (seat 1); finalizes the coin so round 1 is open (or resolved). */
  async function practiceDuel(): Promise<bigint> {
    const receipt = await mined(tournament.connect(alice).createPracticeRoom(3));
    record(gasRows, "createPracticeRoom(3) [pouches + coins, coin queued]", 4, receipt);
    const roomId = await tournament.roomCount();
    const [, , handles] = await duel.pendingReveal(roomId);
    expect(handles.length).to.eq(1);
    const c = await finalizeDuel(roomId);
    const firstHider = events(duel, c.receipt, "CoinFlipped")[0];
    expect(Number(firstHider.args.firstHiderSeat)).to.eq(c.vals[0] ? 1 : 0);
    record(gasRows, "finalize() [coin -> opens round 1]", 0, c.receipt);
    return roomId;
  }

  async function hide(roomId: bigint, signer: HardhatEthersSigner, amount: number) {
    const e = await fhevm.createEncryptedInput(duelAddress, signer.address).add8(amount).encrypt();
    return mined(duel.connect(signer).hide(roomId, e.handles[0], e.inputProof));
  }

  async function guess(roomId: bigint, signer: HardhatEthersSigner, odd: boolean) {
    const e = await fhevm.createEncryptedInput(duelAddress, signer.address).addBool(odd).encrypt();
    return mined(duel.connect(signer).guess(roomId, e.handles[0], e.inputProof));
  }

  async function pouchOf(roomId: bigint, idx: number, signer: HardhatEthersSigner): Promise<number> {
    return Number(
      await fhevm.userDecryptEuint(FhevmType.euint8, await duel.pouchHandle(roomId, idx), duelAddress, signer),
    );
  }

  /**
   * Lobby alice (seat 0) + bob (seat 1) + 6 bots, played through Game 1 (bots 4-7 fall) and Game 2 (alice and
   * bob cross together in round 5, bots never leave row 0) into Game 3. Returns with the coin finalized.
   */
  async function twoHumanFinal(): Promise<{ roomId: bigint; signerOf: (seat: number) => HardhatEthersSigner }> {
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
    record(gasRows, "TrapdoorFloor.finalize() -> HiddenPath.onStageStart (2 bots)", 26 + 2, handoff);
    expect(await tournament.stageOf(roomId)).to.eq(2n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x0f);

    // Game 2: columns 5..7 safe; bots 2, 3 pick 255..1 (always a miss).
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
        else record(gasRows, "HiddenPath.step() [last human -> resolve, 2 humans + 2 bots]", 2 + 10 + 20, rc);
      }
      const [n, , h] = await path.pendingReveal(roomId);
      const res = await fhevm.publicDecrypt([...h]);
      const rc = await mined(path.finalize(roomId, n, res.abiEncodedClearValues, res.decryptionProof));
      if (r === 4) record(gasRows, "HiddenPath.finalize() -> MarblesDuel.onStageStart", 4, rc);
    }
    expect(await tournament.stageOf(roomId)).to.eq(3n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(0x03);

    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Coin);
    expect(v.seats).to.deep.eq([0, 1]);
    // Both start with 10, each readable by its owner only.
    expect(await pouchOf(roomId, 0, alice)).to.eq(10);
    expect(await pouchOf(roomId, 1, bob)).to.eq(10);
    await finalizeDuel(roomId);
    return { roomId, signerOf: (seat: number) => (seat === 0 ? alice : bob) };
  }

  /** Plays one two-human round and returns the reveal. */
  async function playRound(
    roomId: bigint,
    signerOf: (seat: number) => HardhatEthersSigner,
    amount: number,
    odd: boolean,
  ) {
    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    await hide(roomId, signerOf(v.hiderSeat), amount);
    expect((await view(roomId)).phase).to.eq(Phase.Playing); // waits for the guess
    const rc = await guess(roomId, signerOf(v.guesserSeat), odd);
    record(
      gasRows,
      `guess() [last human -> resolve${v.round === MAX_ROUNDS ? ", round 6" : ""}]`,
      resolveOps(false),
      rc,
    );
    const f = await finalizeDuel(roomId);
    const ev = events(duel, f.receipt, "RoundRevealed")[0];
    expect(Number(ev.args.round)).to.eq(v.round);
    expect(Number(ev.args.hiderSeat)).to.eq(v.hiderSeat);
    expect(ev.args.right).to.eq(f.vals[0]);
    expect(ev.args.flag).to.eq(f.vals[1]);
    return { v, right: f.vals[0], flag: f.vals[1], receipt: f.receipt };
  }

  // ------------------------------------------------------------------ Game 3 tests

  it("right, wrong, clamp to the hider's pouch, and an emptied pouch ends the tournament at once", async function () {
    this.timeout(120_000);
    const { roomId, signerOf } = await twoHumanFinal();
    const v1 = await view(roomId);
    expect(v1.round).to.eq(1);
    const H = v1.hiderSeat; // first hider (seat)
    const G = v1.guesserSeat;
    const idx = (seat: number) => seat; // seats 0/1 are finalist indexes 0/1 here

    // Round 1: hide 3, call odd -> right, the guesser takes 3.
    let r = await playRound(roomId, signerOf, 3, true);
    expect(r.right).to.eq(true);
    expect(r.flag).to.eq(false);
    expect(await pouchOf(roomId, idx(H), signerOf(H))).to.eq(7);
    expect(await pouchOf(roomId, idx(G), signerOf(G))).to.eq(13);

    // Round 2: roles swap. Hide 4, call odd -> wrong, the guesser pays 4.
    const v2 = await view(roomId);
    expect(v2.hiderSeat).to.eq(G);
    r = await playRound(roomId, signerOf, 4, true);
    expect(r.right).to.eq(false);
    expect(r.flag).to.eq(false);
    expect(await pouchOf(roomId, idx(G), signerOf(G))).to.eq(17);
    expect(await pouchOf(roomId, idx(H), signerOf(H))).to.eq(3);

    // Round 3: the first hider has 3 and hides 9 -> clamped to 3 (odd). Call odd -> right: hider is empty.
    r = await playRound(roomId, signerOf, 9, true);
    expect(
      Number(await fhevm.userDecryptEuint(FhevmType.euint8, await duel.vaultHandle(roomId), duelAddress, signerOf(H))),
    ).to.eq(3);
    expect(r.right).to.eq(true);
    expect(r.flag).to.eq(true);
    expect(await pouchOf(roomId, idx(H), signerOf(H))).to.eq(0);
    expect(await pouchOf(roomId, idx(G), signerOf(G))).to.eq(20);
    const champ = events(duel, r.receipt, "Champion")[0];
    expect(Number(champ.args.seat)).to.eq(G);
    expect(champ.args.emptiedPouch).to.eq(true);
    const fin = events(tournament, r.receipt, "TournamentFinished")[0];
    expect(Number(fin.args.winners)).to.eq(bit(G));
    expect(await tournament.stageOf(roomId)).to.eq(4n);
    expect(Number(await tournament.aliveOf(roomId))).to.eq(bit(G));
    expect((await view(roomId)).phase).to.eq(Phase.Done);
    record(gasRows, "finalize() [champion -> TournamentFinished]", 0, r.receipt);
  });

  it("a wrong call costs at most the guesser's pouch; paying the last marble loses", async function () {
    const { roomId, signerOf } = await twoHumanFinal();
    const v = await view(roomId);
    // Guesser gets 2, hider 18. Hide 6 (even), call odd -> wrong -> guesser pays min(6, 2) = 2.
    await mined(duel.forcePouches(roomId, v.guesserSeat === 0 ? 2 : 18));
    const r = await playRound(roomId, signerOf, 6, true);
    expect(r.right).to.eq(false);
    expect(r.flag).to.eq(true);
    expect(await pouchOf(roomId, v.guesserSeat, signerOf(v.guesserSeat))).to.eq(0);
    expect(await pouchOf(roomId, v.hiderSeat, signerOf(v.hiderSeat))).to.eq(20);
    expect(Number(events(duel, r.receipt, "Champion")[0].args.seat)).to.eq(v.hiderSeat);
    expect(await tournament.stageOf(roomId)).to.eq(4n);
  });

  it("clamps the hidden amount to 1..min(10, pouch); only the hider can read the vault", async function () {
    const { roomId, signerOf } = await twoHumanFinal();
    const vault = async (seat: number) =>
      Number(
        await fhevm.userDecryptEuint(FhevmType.euint8, await duel.vaultHandle(roomId), duelAddress, signerOf(seat)),
      );

    // 0 -> 1 (odd). Call even -> wrong, guesser pays 1.
    let v = await view(roomId);
    let r = await playRound(roomId, signerOf, 0, false);
    expect(await vault(v.hiderSeat)).to.eq(1);
    expect(r.right).to.eq(false);
    expect(
      await rejects(
        fhevm.userDecryptEuint(FhevmType.euint8, await duel.vaultHandle(roomId), duelAddress, signerOf(v.guesserSeat)),
      ),
    ).to.eq(true);
    expect(await pouchOf(roomId, v.hiderSeat, signerOf(v.hiderSeat))).to.eq(11);

    // 200 -> 10 (hider has 12). Call even -> right, guesser takes 10.
    v = await view(roomId);
    await mined(duel.forcePouches(roomId, v.hiderSeat === 0 ? 12 : 8));
    r = await playRound(roomId, signerOf, 200, false);
    expect(await vault(v.hiderSeat)).to.eq(10);
    expect(r.right).to.eq(true);
    expect(await pouchOf(roomId, v.hiderSeat, signerOf(v.hiderSeat))).to.eq(2);
    expect(await pouchOf(roomId, v.guesserSeat, signerOf(v.guesserSeat))).to.eq(18);

    // 9 with a pouch of 4 -> 4 (even). Call odd -> wrong, guesser pays 4.
    v = await view(roomId);
    await mined(duel.forcePouches(roomId, v.hiderSeat === 0 ? 4 : 16));
    r = await playRound(roomId, signerOf, 9, true);
    expect(await vault(v.hiderSeat)).to.eq(4);
    expect(r.right).to.eq(false);
    expect(r.flag).to.eq(false);
    expect(await pouchOf(roomId, v.hiderSeat, signerOf(v.hiderSeat))).to.eq(8);
    expect(await pouchOf(roomId, v.guesserSeat, signerOf(v.guesserSeat))).to.eq(12);
  });

  for (const [label, finalP0, coin, winner] of [
    ["10-10 tie, coin 1 -> finalist 0", 10, 1, 0],
    ["10-10 tie, coin 0 -> finalist 1", 10, 0, 1],
    ["bigger pouch wins regardless of the coin", 8, 1, 1],
  ] as [string, number, number, number][]) {
    it(`round cap (6): ${label}`, async function () {
      this.timeout(120_000);
      const { roomId, signerOf } = await twoHumanFinal();
      // Rounds 1-5: hide 1, call even -> wrong, guesser pays 1. Nobody empties.
      for (let k = 1; k < MAX_ROUNDS; k++) {
        const r = await playRound(roomId, signerOf, 1, false);
        expect(r.right).to.eq(false);
        expect(r.flag).to.eq(false);
      }
      // Round 6: hide 2, call even -> right, guesser takes 2. Set pouches so finalist 0 ends with finalP0.
      const v = await view(roomId);
      expect(v.round).to.eq(MAX_ROUNDS);
      const p0before = v.guesserSeat === 0 ? finalP0 - 2 : finalP0 + 2;
      await mined(duel.forcePouches(roomId, p0before));
      await mined(duel.forceTieCoin(roomId, coin));
      const r = await playRound(roomId, signerOf, 2, false);
      expect(r.right).to.eq(true);
      expect(r.flag).to.eq(winner === 0); // round 6 flag = "finalist 0 wins"
      expect(await pouchOf(roomId, 0, alice)).to.eq(finalP0);
      const champ = events(duel, r.receipt, "Champion")[0];
      expect(Number(champ.args.seat)).to.eq(winner);
      expect(champ.args.emptiedPouch).to.eq(false);
      expect(Number(events(tournament, r.receipt, "TournamentFinished")[0].args.winners)).to.eq(bit(winner));
      // The pouches themselves were never made public.
      expect(await rejects(fhevm.publicDecrypt([await duel.pouchHandle(roomId, 0)]))).to.eq(true);
    });
  }

  it("privacy: only right/wrong + one flag are public; pouches and the tie coin stay private", async function () {
    const { roomId, signerOf } = await twoHumanFinal();
    const v = await view(roomId);
    await hide(roomId, signerOf(v.hiderSeat), 5);
    await guess(roomId, signerOf(v.guesserSeat), true);
    const [, , handles] = await duel.pendingReveal(roomId);
    expect(handles.length).to.eq(2);
    const p0 = await duel.pouchHandle(roomId, 0);
    const p1 = await duel.pouchHandle(roomId, 1);
    const vault = await duel.vaultHandle(roomId);
    const tie = await duel.tieCoinHandle(roomId);
    for (const h of [p0, p1, vault, tie]) {
      expect(handles).to.not.include(h);
      expect(await rejects(fhevm.publicDecrypt([h]))).to.eq(true);
    }
    // Own pouch only.
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, p0, duelAddress, bob))).to.eq(true);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, p1, duelAddress, alice))).to.eq(true);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, p0, duelAddress, carol))).to.eq(true);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, tie, duelAddress, alice))).to.eq(true);
    expect(await rejects(fhevm.userDecryptEuint(FhevmType.euint8, tie, duelAddress, bob))).to.eq(true);
    // The two queued handles are publicly decryptable (right = true: 5 is odd).
    const res = await fhevm.publicDecrypt([...handles]);
    expect(res.clearValues[handles[0] as `0x${string}`]).to.eq(true);
    expect(res.clearValues[handles[1] as `0x${string}`]).to.eq(false);
  });

  it("roles, deadlines and auto-moves", async function () {
    const receipt = await mined(tournament.connect(alice).createPracticeRoom(3));
    const roomId = await tournament.roomCount();
    expect(events(duel, receipt, "DuelStarted").length).to.eq(1);
    // Before the coin is in, nobody can move.
    const e = await fhevm.createEncryptedInput(duelAddress, alice.address).add8(3).encrypt();
    await expect(duel.connect(alice).hide(roomId, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(
      duel,
      "NotPlaying",
    );
    await finalizeDuel(roomId);

    const v = await view(roomId);
    expect(v.phase).to.eq(Phase.Playing);
    const aliceHides = v.hiderSeat === 0;
    // Wrong role, outsider.
    if (aliceHides) {
      const g = await fhevm.createEncryptedInput(duelAddress, alice.address).addBool(true).encrypt();
      await expect(duel.connect(alice).guess(roomId, g.handles[0], g.inputProof)).to.be.revertedWithCustomError(
        duel,
        "NotYourRole",
      );
    } else {
      await expect(duel.connect(alice).hide(roomId, e.handles[0], e.inputProof)).to.be.revertedWithCustomError(
        duel,
        "NotYourRole",
      );
    }
    const c = await fhevm.createEncryptedInput(duelAddress, carol.address).add8(3).encrypt();
    await expect(duel.connect(carol).hide(roomId, c.handles[0], c.inputProof)).to.be.revertedWithCustomError(
      duel,
      "NotYourRole",
    );

    await expect(duel.advance(roomId)).to.be.revertedWithCustomError(duel, "DeadlineNotPassed");
    await time.increase(ROUND_SECONDS + 46);
    if (aliceHides) {
      await expect(hide(roomId, alice, 3)).to.be.revertedWithCustomError(duel, "PlayingClosed");
    } else {
      await expect(guess(roomId, alice, true)).to.be.revertedWithCustomError(duel, "PlayingClosed");
    }
    const rc = await mined(duel.connect(carol).advance(roomId));
    record(gasRows, "advance() [random move for the human + resolve]", 15, rc);
    const autos = events(duel, rc, aliceHides ? "Hidden" : "Guessed");
    expect(autos.length).to.eq(1);
    expect(Number(autos[0].args.seat)).to.eq(0);
    expect(autos[0].args.auto_).to.eq(true);
    expect((await view(roomId)).phase).to.eq(Phase.Revealing);
    await expect(duel.advance(roomId)).to.be.revertedWithCustomError(duel, "NotPlaying");
    await finalizeDuel(roomId);
    expect((await view(roomId)).round).to.eq(2);
    await expect(duel.connect(alice).onStageStart(roomId)).to.be.revertedWithCustomError(duel, "NotTournament");
  });

  it("practice vs a bot plays to a champion; alice's pouch always matches the public results", async function () {
    this.timeout(300_000);
    for (let n = 0; n < 4; n++) {
      const roomId = await practiceDuel();
      let mine = 10;
      let lastReceipt: TransactionReceipt | undefined;
      for (let guard = 0; guard < 10; guard++) {
        const v = await view(roomId);
        if (v.phase === Phase.Done) break;
        expect(v.phase).to.eq(Phase.Playing);
        const amount = 1 + ((n + v.round) % 10);
        if (v.hiderSeat === 0) {
          const rc = await hide(roomId, alice, amount);
          record(gasRows, `hide() [human hides, bot calls -> resolve]`, resolveOps(true), rc);
        } else {
          const rc = await guess(roomId, alice, v.round % 2 === 0);
          record(gasRows, `guess() [bot hides, human calls -> resolve]`, resolveOps(false), rc);
        }
        const before = mine;
        const f = await finalizeDuel(roomId);
        lastReceipt = f.receipt;
        const [right, flag] = f.vals;
        mine = Number(await pouchOf(roomId, 0, alice));
        if (v.hiderSeat === 0) {
          const a = Math.min(Math.max(Math.min(amount, 10), 1), before);
          expect(mine).to.eq(right ? before - a : before + Math.min(a, 20 - before));
        } else {
          expect(right ? mine > before : mine < before).to.eq(true);
        }
        if (v.round < MAX_ROUNDS) expect(flag).to.eq(mine === 0 || mine === 20);
        if (v.round < MAX_ROUNDS && !flag) record(gasRows, "finalize() [opens next round]", 0, f.receipt);
      }
      const v = await view(roomId);
      expect(v.phase).to.eq(Phase.Done);
      const champ = events(duel, lastReceipt!, "Champion")[0];
      const seat = Number(champ.args.seat);
      if (mine > 10) expect(seat).to.eq(0);
      if (mine < 10) expect(seat).to.eq(1);
      if (mine === 10) {
        const coin = Number(await fhevm.debugger.decryptEuint(FhevmType.euint8, await duel.tieCoinHandle(roomId)));
        expect(seat).to.eq(coin === 1 ? 0 : 1);
      }
      expect(await tournament.stageOf(roomId)).to.eq(4n);
      expect(Number(await tournament.aliveOf(roomId))).to.eq(bit(seat));
    }
  });

  // ------------------------------------------------------------------ end to end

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
    // Game 1 ends (4 bots) -> Game 2 path + 4 bot memories + a bots-only round 1 resolve, all in one tx.
    record(gasRows, "TrapdoorFloor.finalize() -> HiddenPath start + bots-only round 1", 26 + 4 + 2 + 40, handoff);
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
        record(gasRows, `HiddenPath.finalize() [opens + resolves bots-only, ${n} bots]`, 2 + 10 * n, rc);
      }
      if (stage === 3 && Number(await tournament.stageOf(roomId)) === 3) {
        record(gasRows, "MarblesDuel.finalize() [opens + resolves bot vs bot]", 15, rc);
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
