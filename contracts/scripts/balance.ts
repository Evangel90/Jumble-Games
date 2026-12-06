import { ethers } from "hardhat";
async function main() {
  const [s] = await ethers.getSigners();
  const bal = await ethers.provider.getBalance(s.address);
  console.log("deployer", s.address, "balance", ethers.formatEther(bal), "ETH");
}
main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
