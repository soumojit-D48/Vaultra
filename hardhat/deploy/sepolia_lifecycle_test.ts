import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;

const addresses = {
  lendingPool: "0x84bf3938d94ccb9005df21ea003b7e69da0e55b2" as `0x${string}`,
  priceOracle: "0x2624d97a765a96c3b14f6095bec9b4b7514db80b" as `0x${string}`,
  interestRateModel: "0x9651c415c4d3e78a1f71011ff556c81e40957a07" as `0x${string}`,
  mockToken: "0x38a85ba2a8e59d282bb9e89538487ce554059099" as `0x${string}`,
  mockPriceFeed: "0x4d74c697499109c4b52b8b00c57bc12771eda337" as `0x${string}`,
};

async function refreshFeed(walletClient: any, publicClient: any) {
  const feed = await hre.viem.getContractAt("MockV3Aggregator", addresses.mockPriceFeed, {
    walletClient,
  });
  const tx = await feed.write.updateAnswer([200_000_000_00]);
  await publicClient.waitForTransactionReceipt({ hash: tx });
}

async function main() {
  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  const publicClient = await hre.viem.getPublicClient();

  console.log("=== Sepolia Lifecycle Test ===");
  console.log("Deployer:", deployer.account.address);
  console.log("Network: Sepolia\n");

  const token = await hre.viem.getContractAt("MockERC20", addresses.mockToken, {
    walletClient: deployer,
  });
  const pool = await hre.viem.getContractAt("LendingPool", addresses.lendingPool, {
    walletClient: deployer,
  });

  // ─── 1. Mint + Deposit ───
  console.log("--- [1] Minting + Depositing ---");
  await refreshFeed(deployer, publicClient);
  const mintTx = await token.write.mint([deployer.account.address, 20n * WAD]);
  await publicClient.waitForTransactionReceipt({ hash: mintTx });

  const approveTx = await token.write.approve([addresses.lendingPool, 10n * WAD]);
  await publicClient.waitForTransactionReceipt({ hash: approveTx });

  const depositTx = await pool.write.deposit([addresses.mockToken, 10n * WAD]);
  const depositReceipt = await publicClient.waitForTransactionReceipt({ hash: depositTx });
  console.log("  Deposit:", depositReceipt.status);

  // ─── 2. Borrow ───
  console.log("\n--- [2] Borrowing 2 mWETH ---");
  await refreshFeed(deployer, publicClient);
  const borrowTx = await pool.write.borrow([addresses.mockToken, 2n * WAD]);
  const borrowReceipt = await publicClient.waitForTransactionReceipt({ hash: borrowTx });
  console.log("  Borrow:", borrowReceipt.status);

  // ─── 3. Health Factor ───
  const [hf] = await pool.read.getHealthFactor([deployer.account.address]);
  const hfReadable = hf >= 2n ** 64n ? "∞" : (Number(hf) / 1e18).toFixed(4);
  console.log("\n--- [3] Health Factor:", hfReadable, "---");

  // ─── 4. Repay ───
  const pos = await pool.read.getPosition([deployer.account.address, addresses.mockToken]);
  if (pos.borrowedAmount > 0n) {
    console.log("\n--- [4] Repaying debt ---");
    await refreshFeed(deployer, publicClient);
    const approveRepayTx = await token.write.approve([addresses.lendingPool, pos.borrowedAmount]);
    await publicClient.waitForTransactionReceipt({ hash: approveRepayTx });
    const repayTx = await pool.write.repay([addresses.mockToken, pos.borrowedAmount]);
    const repayReceipt = await publicClient.waitForTransactionReceipt({ hash: repayTx });
    console.log("  Repay:", repayReceipt.status);
  } else {
    console.log("\n--- [4] No debt (borrow may have reverted) ---");
  }

  // ─── 5. Withdraw ───
  const pos2 = await pool.read.getPosition([deployer.account.address, addresses.mockToken]);
  if (pos2.deposited > 0n) {
    console.log("\n--- [5] Withdrawing collateral ---");
    await refreshFeed(deployer, publicClient);
    const withdrawTx = await pool.write.withdraw([addresses.mockToken, pos2.deposited], {
      gas: 500_000n,
    });
    const withdrawReceipt = await publicClient.waitForTransactionReceipt({ hash: withdrawTx });
    console.log("  Withdraw:", withdrawReceipt.status);
  } else {
    console.log("\n--- [5] Nothing to withdraw ---");
  }

  // ─── Final ───
  const posFinal = await pool.read.getPosition([deployer.account.address, addresses.mockToken]);
  const balFinal = await token.read.balanceOf([deployer.account.address]);
  console.log("\n--- Final State ---");
  console.log("  Deposited:", posFinal.deposited.toString());
  console.log("  Borrowed:", posFinal.borrowedAmount.toString());
  console.log("  Wallet:", balFinal.toString());

  console.log("\n========================================");
  console.log("  SEPOLIA LIFECYCLE TEST COMPLETE");
  console.log("========================================");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
