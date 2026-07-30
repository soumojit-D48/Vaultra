import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;

async function main() {
  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  const publicClient = await hre.viem.getPublicClient();
  console.log("=== Full Deployment ===");
  console.log("Deployer:", deployer.account.address);
  console.log();

  // ─── 1. Core Protocol ───

  console.log("--- Deploying PriceOracle ---");
  const oracle = await hre.viem.deployContract("PriceOracle", [], { walletClient: deployer });
  console.log("PriceOracle :", oracle.address);

  console.log("--- Deploying InterestRateModel ---");
  const YEAR = 365.25 * 24 * 60 * 60;
  const baseRate    = (2n  * WAD) / BigInt(Math.floor(YEAR));
  const optimalRate = (10n * WAD) / BigInt(Math.floor(YEAR));
  const maxRate     = (50n * WAD) / BigInt(Math.floor(YEAR));
  const optimalUtil = (8n  * WAD) / 10n;

  const rateModel = await hre.viem.deployContract(
    "InterestRateModel",
    [baseRate, optimalRate, maxRate, optimalUtil],
    { walletClient: deployer }
  );
  console.log("InterestRateModel:", rateModel.address);

  console.log("--- Deploying LendingPool ---");
  const pool = await hre.viem.deployContract(
    "LendingPool",
    [deployer.account.address, rateModel.address, oracle.address],
    { walletClient: deployer }
  );
  console.log("LendingPool :", pool.address);

  // ─── 2. Mock Assets ───

  console.log();
  console.log("--- Deploying Mocks ---");
  const token = await hre.viem.deployContract(
    "MockERC20",
    ["Mock Wrapped ETH", "mWETH", 18],
    { walletClient: deployer }
  );
  console.log("MockERC20 (mWETH):", token.address);

  const feed = await hre.viem.deployContract(
    "MockV3Aggregator",
    [8, 200_000_000_00],
    { walletClient: deployer }
  );
  console.log("MockV3Aggregator :", feed.address);

  // ─── 3. Register Market ───

  console.log();
  console.log("--- Registering Market ---");
  const oracleW = await hre.viem.getContractAt("PriceOracle", oracle.address, {
    walletClient: deployer,
  });
  const tx1 = await oracleW.write.setAssetFeed([token.address, feed.address, 0n]);
  await publicClient.waitForTransactionReceipt({ hash: tx1 });
  console.log("Oracle feed set for mWETH");

  const poolW = await hre.viem.getContractAt("LendingPool", pool.address, {
    walletClient: deployer,
  });

  const collateralFactor    = (75n * WAD) / 100n;
  const liquidationThreshold = (80n * WAD) / 100n;
  const liquidationBonus    = (5n  * WAD) / 100n;

  const tx2 = await poolW.write.addMarket([
    token.address,
    feed.address,
    collateralFactor,
    liquidationThreshold,
    liquidationBonus,
  ]);
  await publicClient.waitForTransactionReceipt({ hash: tx2 });
  console.log("Market added for mWETH");
  console.log("  collateralFactor    :", collateralFactor.toString());
  console.log("  liquidationThreshold:", liquidationThreshold.toString());
  console.log("  liquidationBonus   :", liquidationBonus.toString());

  // ─── Verify ───

  console.log();
  console.log("--- Verification ---");
  const market = await poolW.read.getMarket([token.address]);
  console.log("Market asset           :", market.asset);
  console.log("Market priceFeed      :", market.priceFeed);
  console.log("Market totalSupplied  :", market.totalSupplied.toString());
  console.log("Market totalBorrowed  :", market.totalBorrowed.toString());
  console.log("Market borrowIndex    :", market.borrowIndex.toString());
  console.log("Market isActive       :", market.isActive);

  const assets = await poolW.read.getSupportedAssets();
  console.log("Supported assets      :", assets.length);

  console.log();
  console.log("=== Deployment Complete ===");
  console.log("Protocol is ready. One market (mWETH @ $2000) is live.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
