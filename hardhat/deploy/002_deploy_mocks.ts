import hre from "hardhat";
import { saveAddresses } from "./_addresses";

async function main() {
  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  console.log("Deploying mock contracts with:", deployer.account.address);

  // 1. MockERC20 — "Mock Wrapped ETH", symbol "mWETH", 18 decimals
  const token = await hre.viem.deployContract(
    "MockERC20",
    ["Mock Wrapped ETH", "mWETH", 18],
    { walletClient: deployer }
  );
  console.log("MockERC20 (mWETH):", token.address);

  // 2. MockV3Aggregator — 8 decimals (Chainlink standard), initial price $2000
  const feed = await hre.viem.deployContract(
    "MockV3Aggregator",
    [8, 200_000_000_00],
    { walletClient: deployer }
  );
  console.log("MockV3Aggregator :", feed.address);

  // Persist
  saveAddresses({
    mockToken: token.address,
    mockPriceFeed: feed.address,
  });

  console.log("\nMock deployment complete.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
