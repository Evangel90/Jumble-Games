import { ethers } from "hardhat";
import { fees } from "./lib/sepolia";

/** Send test ETH from the deployer to an address: FUND_TO=0x… FUND_ETH=0.004 npx hardhat run scripts/fund.ts --network sepolia */
async function main() {
  const to = process.env.FUND_TO;
  if (!to || !ethers.isAddress(to)) throw new Error("Set FUND_TO to an address");
  const [signer] = await ethers.getSigners();
  const tx = await signer.sendTransaction({
    to,
    value: ethers.parseEther(process.env.FUND_ETH ?? "0.004"),
    ...(await fees()),
  });
  await tx.wait();
  console.log(`sent to ${to}; balance ${ethers.formatEther(await ethers.provider.getBalance(to))} ETH`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
