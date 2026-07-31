import { HardhatUserConfig } from "hardhat/config";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import "@nomicfoundation/hardhat-toolbox-viem";
import "@nomicfoundation/hardhat-verify";
import dotenv from "dotenv";
dotenv.config({ path: resolve(__dirname, "..", ".env") });

// Tasks
import "./tasks/add-market";
import "./tasks/interaction";

mkdirSync(resolve(__dirname, "..", "artifacts", "build-info"), { recursive: true });

const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL || "";
const DEPLOYER_PRIVATE_KEY = process.env.DEPLOYER_PRIVATE_KEY || "";
const ETHERSCAN_API_KEY = process.env.ETHERSCAN_API_KEY || "";

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      evmVersion: "cancun",
    },
  },
  networks: {
    sepolia: {
      url: SEPOLIA_RPC_URL,
      accounts: DEPLOYER_PRIVATE_KEY ? [DEPLOYER_PRIVATE_KEY] : [],
    },
  },
  etherscan: {
    apiKey: ETHERSCAN_API_KEY,
  },
  paths: {
    root: "..",
    sources: "./src",
    tests: "./test",
  },
};

export default config;
