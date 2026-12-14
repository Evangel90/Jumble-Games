import { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { JumbleCup, StageSkipper, Tournament } from "../types";
import { bit, mined } from "./helpers/jumble";

describe("JumbleCup (OpenZeppelin ERC7984 champion prize, mock)", function () {
  let host: HardhatEthersSigner;
  let alice: HardhatEthersSigner;
  let bob: HardhatEthersSigner;
  let outsider: HardhatEthersSigner;
  let tournament: Tournament;
  let skipper: StageSkipper;
  let cup: JumbleCup;
  let cupAddr: string;

  beforeEach(async function () {
    if (!fhevm.isMock) this.skip();
    [host, alice, bob, outsider] = await ethers.getSigners();
    tournament = (await (await ethers.getContractFactory("Tournament")).deploy()) as Tournament;
    const t = await tournament.getAddress();
    skipper = (await (await ethers.getContractFactory("StageSkipper")).deploy(t)) as StageSkipper;
    for (const stage of [1, 2, 3]) await mined(tournament.setModule(stage, await skipper.getAddress()));
    cup = (await (await ethers.getContractFactory("JumbleCup")).deploy(t)) as JumbleCup;
    cupAddr = await cup.getAddress();
  });

  /** host (seat 0), alice (seat 1), bob (seat 2) + 5 bots; seats 0..7 → 4 → 2 → `champion`. */
  async function finishedRoom(championSeat: number): Promise<bigint> {
    await mined(tournament.connect(host).createRoom());
    const roomId = await tournament.roomCount();
    await mined(tournament.connect(alice).joinRoom(roomId));
    await mined(tournament.connect(bob).joinRoom(roomId));
    await mined(tournament.connect(host).startRoom(roomId));
    await mined(skipper.advance(roomId, 0x0f));
    await mined(skipper.advance(roomId, bit(championSeat) | bit(championSeat === 0 ? 1 : 0)));
    await mined(skipper.advance(roomId, bit(championSeat)));
    expect(await tournament.stageOf(roomId)).to.eq(4n);
    return roomId;
  }

  const balanceOf = async (who: HardhatEthersSigner) =>
    fhevm.userDecryptEuint(FhevmType.euint64, await cup.confidentialBalanceOf(who.address), cupAddr, who);

  it("is an ERC7984 token", async function () {
    expect(await cup.name()).to.equal("Jumble Cup");
    expect(await cup.symbol()).to.equal("CUP");
    expect(await cup.decimals()).to.equal(0);
    expect(await cup.supportsInterface("0x01ffc9a7")).to.equal(true); // ERC165
  });

  it("the champion claims a secret prize of 100..1123 that only they can decrypt", async function () {
    const roomId = await finishedRoom(1);
    expect(await cup.canClaim(roomId, alice.address)).to.equal(true);
    await expect(cup.connect(alice).claimCup(roomId)).to.emit(cup, "CupClaimed");

    const won = await balanceOf(alice);
    expect(won >= 100n && won <= 1123n).to.equal(true);
    expect(await cup.claimed(roomId)).to.equal(true);
    expect(await cup.canClaim(roomId, alice.address)).to.equal(false);

    const handle = await cup.confidentialBalanceOf(alice.address);
    let leaked = true;
    try {
      await fhevm.userDecryptEuint(FhevmType.euint64, handle, cupAddr, bob);
    } catch {
      leaked = false;
    }
    expect(leaked).to.equal(false);
  });

  it("only the champion of a finished room can claim, and only once", async function () {
    await mined(tournament.connect(host).createRoom());
    const lobby = await tournament.roomCount();
    await expect(cup.connect(host).claimCup(lobby)).to.be.revertedWithCustomError(cup, "NotFinished");

    const roomId = await finishedRoom(2);
    await expect(cup.connect(alice).claimCup(roomId)).to.be.revertedWithCustomError(cup, "NotChampion");
    await expect(cup.connect(outsider).claimCup(roomId)).to.be.revertedWithCustomError(cup, "NotChampion");
    await mined(cup.connect(bob).claimCup(roomId));
    await expect(cup.connect(bob).claimCup(roomId)).to.be.revertedWithCustomError(cup, "AlreadyClaimed");
  });

  it("a bot champion leaves nothing to claim", async function () {
    const roomId = await finishedRoom(3); // seat 3 is a bot
    for (const p of [host, alice, bob]) expect(await cup.canClaim(roomId, p.address)).to.equal(false);
  });

  it("cups add up across wins and move with confidential transfers", async function () {
    await mined(cup.connect(alice).claimCup(await finishedRoom(1)));
    const first = await balanceOf(alice);
    await mined(cup.connect(alice).claimCup(await finishedRoom(1)));
    const total = await balanceOf(alice);
    expect(total > first).to.equal(true);

    const enc = await fhevm.createEncryptedInput(cupAddr, alice.address).add64(50).encrypt();
    await mined(
      cup.connect(alice)["confidentialTransfer(address,bytes32,bytes)"](bob.address, enc.handles[0], enc.inputProof),
    );
    expect(await balanceOf(alice)).to.equal(total - 50n);
    expect(await balanceOf(bob)).to.equal(50n);
  });
});
