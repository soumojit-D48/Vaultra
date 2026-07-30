import hre from "hardhat";
import { saveAddresses } from "./_addresses";

const WAD = 1_000_000_000_000_000_000n;

async function main() {
  const walletClients = await hre.viem.getWalletClients();
  const deployer = walletClients[0];
  console.log("Deploying core contracts with:", deployer.account.address);

  // 1. PriceOracle (no constructor args)
  const oracle = await hre.viem.deployContract("PriceOracle", [], { walletClient: deployer });
  console.log("PriceOracle  :", oracle.address);

  // 2. InterestRateModel
  //    Parameters in WAD per second:
  //      baseRate       = 2% per year
  //      optimalRate    = 10% per year
  //      maxRate        = 50% per year
  //      optimalUtil    = 80%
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

  // 3. LendingPool(owner, rateModel, oracle)
  const pool = await hre.viem.deployContract(
    "LendingPool",
    [deployer.account.address, rateModel.address, oracle.address],
    { walletClient: deployer }
  );
  console.log("LendingPool  :", pool.address);

  // Persist addresses for subsequent scripts
  saveAddresses({
    priceOracle: oracle.address,
    interestRateModel: rateModel.address,
    lendingPool: pool.address,
  });

  console.log("\nCore deployment complete. Addresses saved to deployed-addresses.json");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
