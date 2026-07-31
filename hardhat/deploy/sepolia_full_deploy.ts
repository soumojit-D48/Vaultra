import hre from "hardhat";
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

const WAD = 1_000_000_000_000_000_000n;

const SHARED_DIR = resolve(__dirname, "..", "..", "packages", "shared");
const SEPOLIA_ADDR_FILE = resolve(SHARED_DIR, "addresses", "sepolia.ts");
const ABIS_DIR = resolve(SHARED_DIR, "abis");

function extractABI(contractName: string, artifact: any): any[] {
  return artifact.abi;
}

async function main() {
  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  const publicClient = await hre.viem.getPublicClient();
  console.log("=== Sepolia Full Deployment ===");
  console.log("Deployer:", deployer.account.address);
  console.log("Network: Sepolia\n");

  // ─── 1. Deploy Core Protocol ───

  console.log("--- [1/7] Deploying PriceOracle ---");
  const oracle = await hre.viem.deployContract("PriceOracle", [], { walletClient: deployer });
  console.log("  PriceOracle:", oracle.address);

  console.log("--- [2/7] Deploying InterestRateModel ---");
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
  console.log("  InterestRateModel:", rateModel.address);

  console.log("--- [3/7] Deploying LendingPool ---");
  const pool = await hre.viem.deployContract(
    "LendingPool",
    [deployer.account.address, rateModel.address, oracle.address],
    { walletClient: deployer }
  );
  console.log("  LendingPool:", pool.address);

  // ─── 2. Deploy Mocks for testing ───

  console.log("--- [4/7] Deploying MockERC20 (mWETH) ---");
  const token = await hre.viem.deployContract(
    "MockERC20",
    ["Mock Wrapped ETH", "mWETH", 18],
    { walletClient: deployer }
  );
  console.log("  MockERC20:", token.address);

  console.log("--- [5/7] Deploying MockV3Aggregator ---");
  const feed = await hre.viem.deployContract(
    "MockV3Aggregator",
    [8, 200_000_000_00],
    { walletClient: deployer }
  );
  console.log("  MockV3Aggregator:", feed.address);

  // ─── 3. Wire oracle + register market ───

  console.log("--- [6/7] Setting oracle feed + registering market ---");
  const oracleW = await hre.viem.getContractAt("PriceOracle", oracle.address, {
    walletClient: deployer,
  });
  const tx1 = await oracleW.write.setAssetFeed([token.address, feed.address, 0n]);
  await publicClient.waitForTransactionReceipt({ hash: tx1 });
  console.log("  Oracle feed set for mWETH");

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
  console.log("  Market added for mWETH");

  // ─── 4. Verify market ───

  const market = await poolW.read.getMarket([token.address]);
  console.log("\n--- Market State ---");
  console.log("  asset              :", market.asset);
  console.log("  priceFeed          :", market.priceFeed);
  console.log("  collateralFactor   :", market.collateralFactor.toString());
  console.log("  liquidationThreshold:", market.liquidationThreshold.toString());
  console.log("  liquidationBonus   :", market.liquidationBonus.toString());
  console.log("  isActive           :", market.isActive);
  console.log("  borrowIndex        :", market.borrowIndex.toString());

  // ─── 5. Verify on Etherscan ───

  console.log("\n--- [7/7] Verifying contracts on Etherscan ---");

  const YEAR_NUM = Math.floor(YEAR);

  try {
    await hre.run("verify:verify", {
      address: oracle.address,
      constructorArguments: [],
    });
    console.log("  PriceOracle verified ✓");
  } catch (e: any) {
    console.log("  PriceOracle verify:", e.message?.includes("Already Verified") ? "already verified" : e.message);
  }

  try {
    await hre.run("verify:verify", {
      address: rateModel.address,
      constructorArguments: [baseRate, optimalRate, maxRate, optimalUtil],
    });
    console.log("  InterestRateModel verified ✓");
  } catch (e: any) {
    console.log("  InterestRateModel verify:", e.message?.includes("Already Verified") ? "already verified" : e.message);
  }

  try {
    await hre.run("verify:verify", {
      address: pool.address,
      constructorArguments: [deployer.account.address, rateModel.address, oracle.address],
    });
    console.log("  LendingPool verified ✓");
  } catch (e: any) {
    console.log("  LendingPool verify:", e.message?.includes("Already Verified") ? "already verified" : e.message);
  }

  try {
    await hre.run("verify:verify", {
      address: token.address,
      constructorArguments: ["Mock Wrapped ETH", "mWETH", 18],
    });
    console.log("  MockERC20 verified ✓");
  } catch (e: any) {
    console.log("  MockERC20 verify:", e.message?.includes("Already Verified") ? "already verified" : e.message);
  }

  try {
    await hre.run("verify:verify", {
      address: feed.address,
      constructorArguments: [8, 200_000_000_00],
    });
    console.log("  MockV3Aggregator verified ✓");
  } catch (e: any) {
    console.log("  MockV3Aggregator verify:", e.message?.includes("Already Verified") ? "already verified" : e.message);
  }

  // ─── 6. Save addresses to packages/shared/addresses/sepolia.ts ───

  console.log("\n--- Saving addresses to shared package ---");
  mkdirSync(resolve(SHARED_DIR, "addresses"), { recursive: true });

  const sepoliaAddrContent = `// Deployed contract addresses on Sepolia
// Auto-generated by deploy/sepolia_full_deploy.ts

export const addresses = {
  lendingPool: "${pool.address}" as \`0x\${string}\`,
  priceOracle: "${oracle.address}" as \`0x\${string}\`,
  interestRateModel: "${rateModel.address}" as \`0x\${string}\`,
  mockToken: "${token.address}" as \`0x\${string}\`,
  mockPriceFeed: "${feed.address}" as \`0x\${string}\`,
} as const;

export type VaultraContracts = keyof typeof addresses;
`;
  writeFileSync(SEPOLIA_ADDR_FILE, sepoliaAddrContent);
  console.log("  Written:", SEPOLIA_ADDR_FILE);

  // ─── 7. Generate ABI files ───

  console.log("\n--- Generating ABI files ---");
  mkdirSync(ABIS_DIR, { recursive: true });

  const contracts = ["PriceOracle", "InterestRateModel", "LendingPool", "MockERC20", "MockV3Aggregator"];

  for (const name of contracts) {
    const artifact = await hre.artifacts.readArtifact(name);
    const abi = extractABI(name, artifact);
    const abiPath = resolve(ABIS_DIR, `${name}.json`);
    writeFileSync(abiPath, JSON.stringify(abi, null, 2) + "\n");
    console.log("  Written:", abiPath);
  }

  // ─── Summary ───

  console.log("\n========================================");
  console.log("  SEPOLIA DEPLOYMENT COMPLETE");
  console.log("========================================\n");
  console.log("Contracts:");
  console.log("  PriceOracle       :", oracle.address);
  console.log("  InterestRateModel :", rateModel.address);
  console.log("  LendingPool       :", pool.address);
  console.log("  MockERC20 (mWETH) :", token.address);
  console.log("  MockV3Aggregator  :", feed.address);
  console.log("\nEtherscan links:");
  console.log("  https://sepolia.etherscan.io/address/" + oracle.address);
  console.log("  https://sepolia.etherscan.io/address/" + rateModel.address);
  console.log("  https://sepolia.etherscan.io/address/" + pool.address);
  console.log("  https://sepolia.etherscan.io/address/" + token.address);
  console.log("  https://sepolia.etherscan.io/address/" + feed.address);
  console.log("\nAddresses saved to:", SEPOLIA_ADDR_FILE);
  console.log("ABIs saved to:", ABIS_DIR);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
