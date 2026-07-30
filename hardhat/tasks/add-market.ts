import { task } from "hardhat/config";
import type { HardhatRuntimeEnvironment } from "hardhat/types";
import { loadAddresses } from "../deploy/_addresses";

const WAD = 1_000_000_000_000_000_000n;

task("add-market", "Register a new market in the LendingPool (owner only)")
  .addParam("asset", "ERC20 token address")
  .addParam("feed", "Chainlink price feed address")
  .addOptionalParam("collateral", "Collateral factor in % (default: 75)", "75")
  .addOptionalParam("threshold", "Liquidation threshold in % (default: 80)", "80")
  .addOptionalParam("bonus", "Liquidation bonus in % (default: 5)", "5")
  .setAction(async (taskArgs, hre: HardhatRuntimeEnvironment) => {
    const addrs = loadAddresses();
    if (!addrs.lendingPool) {
      throw new Error("LendingPool not deployed. Run deploy scripts first.");
    }

    const walletClients = await hre.viem.getWalletClients();
    const owner = walletClients[0];
    const publicClient = await hre.viem.getPublicClient();

    const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool, {
      walletClient: owner,
    });

    const collateralFactor = (BigInt(taskArgs.collateral) * WAD) / 100n;
    const liquidationThreshold = (BigInt(taskArgs.threshold) * WAD) / 100n;
    const liquidationBonus = (BigInt(taskArgs.bonus) * WAD) / 100n;

    console.log("Adding market:");
    console.log("  asset             :", taskArgs.asset);
    console.log("  feed              :", taskArgs.feed);
    console.log("  collateralFactor  :", collateralFactor.toString());
    console.log("  liq. threshold    :", liquidationThreshold.toString());
    console.log("  liq. bonus        :", liquidationBonus.toString());

    const tx = await pool.write.addMarket([
      taskArgs.asset,
      taskArgs.feed,
      collateralFactor,
      liquidationThreshold,
      liquidationBonus,
    ]);
    const receipt = await publicClient.waitForTransactionReceipt({ hash: tx });
    console.log("\nMarket added. tx:", receipt.transactionHash);
  });
