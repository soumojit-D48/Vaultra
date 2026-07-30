import { task } from "hardhat/config";
import type { HardhatRuntimeEnvironment } from "hardhat/types";
import { loadAddresses } from "../deploy/_addresses";

const WAD = 1_000_000_000_000_000_000n;

task("pool:market", "Show market state for an asset")
  .addParam("asset", "ERC20 token address")
  .setAction(async (taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) throw new Error("LendingPool not deployed.");

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
    const m = await pool.read.getMarket([taskArgs.asset]);

    console.log("Market:", taskArgs.asset);
    console.log("  asset              :", m.asset);
    console.log("  priceFeed          :", m.priceFeed);
    console.log("  collateralFactor   :", m.collateralFactor.toString());
    console.log("  liquidationThreshold:", m.liquidationThreshold.toString());
    console.log("  liquidationBonus   :", m.liquidationBonus.toString());
    console.log("  isActive           :", m.isActive);
    console.log("  totalSupplied      :", m.totalSupplied.toString());
    console.log("  totalBorrowed      :", m.totalBorrowed.toString());
    console.log("  borrowIndex        :", m.borrowIndex.toString());
    console.log("  lastAccrual        :", m.lastAccrualTimestamp.toString());
  });

task("pool:position", "Show a user's position in a market")
  .addParam("user", "User address")
  .addParam("asset", "ERC20 token address")
  .setAction(async (taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) throw new Error("LendingPool not deployed.");

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
    const p = await pool.read.getPosition([taskArgs.user, taskArgs.asset]);

    console.log("Position for", taskArgs.user, "in", taskArgs.asset);
    console.log("  deposited           :", p.deposited.toString());
    console.log("  borrowedAmount      :", p.borrowedAmount.toString());
    console.log("  borrowIndexAtDeposit:", p.borrowIndexAtDeposit.toString());
  });

task("pool:health", "Show a user's health factor")
  .addParam("user", "User address")
  .setAction(async (taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) throw new Error("LendingPool not deployed.");

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
    const [hf, collateral, borrow] = await pool.read.getHealthFactor([taskArgs.user]);

    const hfReadable = hf >= 2n ** 64n ? "∞ (no debt)" : (Number(hf) / 1e18).toFixed(4);

    console.log("Health Factor for", taskArgs.user);
    console.log("  healthFactor       :", hfReadable);
    console.log("  collateralValueUsd :", collateral.toString());
    console.log("  borrowValueUsd     :", borrow.toString());
  });

task("pool:rate", "Show the current borrow rate for a market")
  .addParam("asset", "ERC20 token address")
  .setAction(async (taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) throw new Error("LendingPool not deployed.");

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
    const rate = await pool.read.getBorrowRate([taskArgs.asset]);

    const YEAR = 365.25 * 24 * 60 * 60;
    const ratePerYear = (Number(rate) * YEAR) / 1e18;

    console.log("Borrow rate for", taskArgs.asset);
    console.log("  raw (WAD/s)  :", rate.toString());
    console.log("  annualized   :", (ratePerYear * 100).toFixed(2) + "%");
  });

task("pool:assets", "List all supported assets")
  .setAction(async (_taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) throw new Error("LendingPool not deployed.");

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
    const assets = await pool.read.getSupportedAssets();

    console.log("Supported assets (" + assets.length + "):");
    assets.forEach((a: string, i: number) => console.log("  " + i + ":", a));
  });

task("pool:addresses", "Show deployed contract addresses")
  .setAction(async () => {
    const addrs = loadAddresses();
    console.log("Deployed addresses:");
    Object.entries(addrs).forEach(([k, v]) => {
      console.log("  " + k + ":", v || "(not deployed)");
    });
  });
