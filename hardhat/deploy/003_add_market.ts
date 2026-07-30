import hre from "hardhat";
import { loadAddresses } from "./_addresses";

const WAD = 1_000_000_000_000_000_000n;

async function main() {
  const addrs = loadAddresses();
  if (!addrs.lendingPool || !addrs.priceOracle || !addrs.mockToken || !addrs.mockPriceFeed) {
    throw new Error(
      "Missing addresses. Run 001 and 002 first.\n" + JSON.stringify(addrs, null, 2)
    );
  }

  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  const publicClient = await hre.viem.getPublicClient();
  console.log("Registering market with:", deployer.account.address);

  // --- Configure PriceOracle feed ---
  const oracle = await hre.viem.getContractAt("PriceOracle", addrs.priceOracle);
  const oracleWithDeployer = await hre.viem.getContractAt("PriceOracle", addrs.priceOracle, {
    walletClient: deployer,
  });

  const feedTx = await oracleWithDeployer.write.setAssetFeed([
    addrs.mockToken,
    addrs.mockPriceFeed,
    0n,
  ]);
  await publicClient.waitForTransactionReceipt({ hash: feedTx });
  console.log("Oracle feed set for", addrs.mockToken);

  // --- Register market in LendingPool ---
  const poolWithDeployer = await hre.viem.getContractAt("LendingPool", addrs.lendingPool, {
    walletClient: deployer,
  });

  const collateralFactor    = (75n * WAD) / 100n;
  const liquidationThreshold = (80n * WAD) / 100n;
  const liquidationBonus    = (5n  * WAD) / 100n;

  const marketTx = await poolWithDeployer.write.addMarket([
    addrs.mockToken,
    addrs.mockPriceFeed,
    collateralFactor,
    liquidationThreshold,
    liquidationBonus,
  ]);
  await publicClient.waitForTransactionReceipt({ hash: marketTx });
  console.log("Market added for mWETH");
  console.log("  collateralFactor    :", collateralFactor.toString());
  console.log("  liquidationThreshold:", liquidationThreshold.toString());
  console.log("  liquidationBonus   :", liquidationBonus.toString());

  // --- Verify ---
  const pool = await hre.viem.getContractAt("LendingPool", addrs.lendingPool);
  const market = await pool.read.getMarket([addrs.mockToken]);
  console.log("\nMarket state from contract:");
  console.log("  asset          :", market.asset);
  console.log("  totalSupplied  :", market.totalSupplied.toString());
  console.log("  totalBorrowed  :", market.totalBorrowed.toString());
  console.log("  borrowIndex    :", market.borrowIndex.toString());
  console.log("  isActive       :", market.isActive);

  console.log("\nMarket registration complete. Protocol is ready for use.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
