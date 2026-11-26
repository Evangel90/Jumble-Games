import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-chai-matchers";
import "@nomicfoundation/hardhat-ethers";
import "@nomicfoundation/hardhat-verify";
import "@typechain/hardhat";
import "hardhat-deploy";
import "hardhat-gas-reporter";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { HardhatUserConfig } from "hardhat/config";
import { vars } from "hardhat/config";
import "solidity-coverage";

import "./tasks/accounts";
import "./tasks/FHECounter";

// Secrets can live in the repo-root .env (git-ignored) or contracts/.env.
for (const file of [resolve(__dirname, "../.env"), resolve(__dirname, ".env")]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

// Run 'npx hardhat vars setup' to see the list of variables that need to be set

// Each setting is read from the process environment first, then from `npx hardhat vars set <NAME>`.
function setting(name: string, fallback = ""): string {
  const fromEnv = process.env[name];
  if (fromEnv !== undefined && fromEnv !== "") return fromEnv;
  return vars.has(name) ? vars.get(name) : fallback;
}

const DEFAULT_MNEMONIC = "test test test test test test test test test test test junk";
const MNEMONIC: string = setting("MNEMONIC", DEFAULT_MNEMONIC);
// Sepolia signer: PRIVATE_KEY wins over MNEMONIC when both are set.
const PRIVATE_KEY: string = setting("PRIVATE_KEY");
const INFURA_API_KEY: string = setting("INFURA_API_KEY");
// RPC: SEPOLIA_RPC_URL, else Infura if INFURA_API_KEY is set, else a public keyless endpoint.
const SEPOLIA_RPC_URL: string =
  setting("SEPOLIA_RPC_URL") ||
  (INFURA_API_KEY ? `https://sepolia.infura.io/v3/${INFURA_API_KEY}` : "https://ethereum-sepolia-rpc.publicnode.com");

const sepoliaAccounts = PRIVATE_KEY
  ? [PRIVATE_KEY.startsWith("0x") ? PRIVATE_KEY : `0x${PRIVATE_KEY}`]
  : { mnemonic: MNEMONIC, path: "m/44'/60'/0'/0/", count: 10 };

const config: HardhatUserConfig = {
  defaultNetwork: "hardhat",
  namedAccounts: {
    deployer: 0,
  },
  etherscan: {
    apiKey: {
      sepolia: setting("ETHERSCAN_API_KEY"),
    },
  },
  gasReporter: {
    currency: "USD",
    enabled: process.env.REPORT_GAS ? true : false,
    excludeContracts: [],
  },
  networks: {
    hardhat: {
      accounts: {
        mnemonic: MNEMONIC,
      },
      chainId: 31337,
    },
    anvil: {
      accounts: {
        mnemonic: MNEMONIC,
        path: "m/44'/60'/0'/0/",
        count: 10,
      },
      chainId: 31337,
      url: "http://localhost:8545",
    },
    sepolia: {
      accounts: sepoliaAccounts,
      chainId: 11155111,
      url: SEPOLIA_RPC_URL,
      timeout: 120_000,
    },
  },
  paths: {
    artifacts: "./artifacts",
    cache: "./cache",
    sources: "./contracts",
    tests: "./test",
  },
  solidity: {
    version: "0.8.27",
    settings: {
      metadata: {
        // Not including the metadata hash
        // https://github.com/paulrberg/hardhat-template/issues/31
        bytecodeHash: "none",
      },
      // Disable the optimizer when debugging
      // https://hardhat.org/hardhat-network/#solidity-optimizer-support
      optimizer: {
        enabled: true,
        runs: 800,
      },
      evmVersion: "cancun",
    },
  },
  typechain: {
    outDir: "types",
    target: "ethers-v6",
  },
};

export default config;
