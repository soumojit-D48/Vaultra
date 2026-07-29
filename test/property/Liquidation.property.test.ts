import { expect } from "chai";
import hre from "hardhat";
import fc from "fast-check";

const WAD = 1_000_000_000_000_000_000n;
const ETH_PRICE = 2000_00000000n;
const INITIAL_MINT = 100_000n * WAD;
const COLLATERAL_FACTOR = 75n * WAD / 100n;
const LIQUIDATION_THRESHOLD = 80n * WAD / 100n;
const LIQUIDATION_BONUS = 5n * WAD / 100n;

async function expectRevert(promise: Promise<any>, errorSig: string) {
  try {
    await promise;
    expect.fail("Expected revert but call succeeded");
  } catch (e: any) {
    expect(e.message).to.include(errorSig);
  }
}

describe("Liquidation — Property Tests", function () {
  this.timeout(180_000);

  /**
   * Deploy a fresh protocol + set up a liquidatable position in one shot.
   * Returns all the data needed for assertions.
   */
  async function liquidateWithParams(
    depositAmt: bigint,
    borrowAmt: bigint,
    repayAmt: bigint
  ) {
    const walletClients = await hre.viem.getWalletClients();
    const owner = walletClients[0];
    const depositor = walletClients[3];

    const collateralToken = await hre.viem.deployContract("MockERC20", ["Col", "COL", 18]);
    const debtToken = await hre.viem.deployContract("MockERC20", ["Debt", "DBT", 18]);
    const collateralFeed = await hre.viem.deployContract("MockV3Aggregator", [8, ETH_PRICE]);
    const debtFeed = await hre.viem.deployContract("MockV3Aggregator", [8, ETH_PRICE]);
    const oracle = await hre.viem.deployContract("PriceOracle");
    const rateModel = await hre.viem.deployContract("InterestRateModel", [
      (2n * WAD) / 100n, (10n * WAD) / 100n, (50n * WAD) / 100n, (8n * WAD) / 10n,
    ]);

    const pool = await hre.viem.deployContract("LendingPool", [
      owner.account.address, rateModel.address, oracle.address,
    ]);

    await oracle.write.setAssetFeed([collateralToken.address, collateralFeed.address, 0n]);
    await oracle.write.setAssetFeed([debtToken.address, debtFeed.address, 0n]);
    await pool.write.addMarket([
      collateralToken.address, collateralFeed.address,
      COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
    ]);
    await pool.write.addMarket([
      debtToken.address, debtFeed.address,
      COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
    ]);

    // Seed liquidity
    await debtToken.write.mint([depositor.account.address, INITIAL_MINT]);
    await debtToken.write.approve([pool.address, INITIAL_MINT], { account: depositor.account });
    await pool.write.deposit([debtToken.address, INITIAL_MINT], { account: depositor.account });

    // Borrower: deposit collateral, borrow debt
    const borrower = walletClients[1];
    await collateralToken.write.mint([borrower.account.address, INITIAL_MINT]);
    await collateralToken.write.approve([pool.address, depositAmt], { account: borrower.account });
    await pool.write.deposit([collateralToken.address, depositAmt], { account: borrower.account });
    await pool.write.borrow([debtToken.address, borrowAmt], { account: borrower.account });

    // Raise debt price to make position liquidatable
    const minDebtPrice = (depositAmt * ETH_PRICE * LIQUIDATION_THRESHOLD) / (borrowAmt * WAD) + 1n;
    const debtPrice = minDebtPrice > 3000_00000000n ? minDebtPrice : 3000_00000000n;
    await debtFeed.write.updateAnswer([debtPrice]);

    const [hfBefore] = await pool.read.getHealthFactor([borrower.account.address]);
    if (hfBefore >= WAD) return null;

    // Cap repay to close factor
    const maxRepayable = (borrowAmt * 5n) / 10n;
    const actualRepay = repayAmt > maxRepayable ? maxRepayable : repayAmt;
    if (actualRepay === 0n) return null;

    // Liquidator
    const liquidator = walletClients[2];
    await debtToken.write.mint([liquidator.account.address, INITIAL_MINT]);
    await debtToken.write.approve([pool.address, actualRepay], { account: liquidator.account });

    const liqCollBefore = await collateralToken.read.balanceOf([liquidator.account.address]);

    await pool.write.liquidate(
      [borrower.account.address, debtToken.address, collateralToken.address, actualRepay],
      { account: liquidator.account }
    );

    const [hfAfter] = await pool.read.getHealthFactor([borrower.account.address]);
    const liqCollAfter = await collateralToken.read.balanceOf([liquidator.account.address]);
    const posAfter = await pool.read.getPosition([borrower.account.address, debtToken.address]);
    const debtMarket = await pool.read.getMarket([debtToken.address]);
    const collMarket = await pool.read.getMarket([collateralToken.address]);

    return {
      hfBefore, hfAfter, actualRepay, depositAmt, borrowAmt,
      collateralSeized: liqCollAfter - liqCollBefore,
      posAfter, debtMarket, collMarket,
    };
  }

  describe("HF improvement after liquidation", function () {
    it("health factor always improves after a valid liquidation", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 500n * WAD, max: 2000n * WAD }),
          fc.bigInt({ min: 300n * WAD, max: 1200n * WAD }),
          fc.bigInt({ min: 1n * WAD, max: 600n * WAD }),
          async (depositAmt, borrowAmt, repayAmt) => {
            const maxBorrow = (depositAmt * COLLATERAL_FACTOR) / WAD;
            if (borrowAmt > maxBorrow || repayAmt > borrowAmt) return;
            const r = await liquidateWithParams(depositAmt, borrowAmt, repayAmt);
            if (!r) return;
            expect(r.hfAfter > r.hfBefore).to.equal(true);
          }
        ),
        { numRuns: 5 }
      );
    });
  });

  describe("Protocol solvency", function () {
    it("totalSupplied >= totalBorrowed after liquidation", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 500n * WAD, max: 2000n * WAD }),
          fc.bigInt({ min: 300n * WAD, max: 1200n * WAD }),
          fc.bigInt({ min: 1n * WAD, max: 600n * WAD }),
          async (depositAmt, borrowAmt, repayAmt) => {
            const maxBorrow = (depositAmt * COLLATERAL_FACTOR) / WAD;
            if (borrowAmt > maxBorrow || repayAmt > borrowAmt) return;
            const r = await liquidateWithParams(depositAmt, borrowAmt, repayAmt);
            if (!r) return;
            expect(r.debtMarket.totalSupplied >= r.debtMarket.totalBorrowed).to.equal(true);
            expect(r.collMarket.totalSupplied >= r.collMarket.totalBorrowed).to.equal(true);
          }
        ),
        { numRuns: 5 }
      );
    });
  });

  describe("Collateral seized <= deposited", function () {
    it("liquidator never receives more collateral than borrower deposited", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 500n * WAD, max: 2000n * WAD }),
          fc.bigInt({ min: 300n * WAD, max: 1200n * WAD }),
          fc.bigInt({ min: 1n * WAD, max: 600n * WAD }),
          async (depositAmt, borrowAmt, repayAmt) => {
            const maxBorrow = (depositAmt * COLLATERAL_FACTOR) / WAD;
            if (borrowAmt > maxBorrow || repayAmt > borrowAmt) return;
            const r = await liquidateWithParams(depositAmt, borrowAmt, repayAmt);
            if (!r) return;
            expect(r.collateralSeized <= r.depositAmt).to.equal(true);
          }
        ),
        { numRuns: 5 }
      );
    });
  });

  describe("Close factor enforcement", function () {
    it("reverts when repayAmount exceeds 50% of debt", async function () {
      const walletClients = await hre.viem.getWalletClients();
      const owner = walletClients[0];
      const depositor = walletClients[3];
      const borrower = walletClients[1];
      const liquidator = walletClients[2];

      const collateralToken = await hre.viem.deployContract("MockERC20", ["Col", "COL", 18]);
      const debtToken = await hre.viem.deployContract("MockERC20", ["Debt", "DBT", 18]);
      const collateralFeed = await hre.viem.deployContract("MockV3Aggregator", [8, ETH_PRICE]);
      const debtFeed = await hre.viem.deployContract("MockV3Aggregator", [8, ETH_PRICE]);
      const oracle = await hre.viem.deployContract("PriceOracle");
      const rateModel = await hre.viem.deployContract("InterestRateModel", [
        (2n * WAD) / 100n, (10n * WAD) / 100n, (50n * WAD) / 100n, (8n * WAD) / 10n,
      ]);

      const pool = await hre.viem.deployContract("LendingPool", [
        owner.account.address, rateModel.address, oracle.address,
      ]);

      await oracle.write.setAssetFeed([collateralToken.address, collateralFeed.address, 0n]);
      await oracle.write.setAssetFeed([debtToken.address, debtFeed.address, 0n]);
      await pool.write.addMarket([
        collateralToken.address, collateralFeed.address,
        COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
      ]);
      await pool.write.addMarket([
        debtToken.address, debtFeed.address,
        COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
      ]);

      await debtToken.write.mint([depositor.account.address, INITIAL_MINT]);
      await debtToken.write.approve([pool.address, INITIAL_MINT], { account: depositor.account });
      await pool.write.deposit([debtToken.address, INITIAL_MINT], { account: depositor.account });

      const depositAmt = 1000n * WAD;
      const borrowAmt = 750n * WAD;
      await collateralToken.write.mint([borrower.account.address, INITIAL_MINT]);
      await collateralToken.write.approve([pool.address, depositAmt], { account: borrower.account });
      await pool.write.deposit([collateralToken.address, depositAmt], { account: borrower.account });
      await pool.write.borrow([debtToken.address, borrowAmt], { account: borrower.account });
      await debtFeed.write.updateAnswer([3000_00000000n]);

      const [hf] = await pool.read.getHealthFactor([borrower.account.address]);
      if (hf >= WAD) return;

      const tooMuch = (borrowAmt * 5n) / 10n + 1n;
      await debtToken.write.mint([liquidator.account.address, INITIAL_MINT]);
      await debtToken.write.approve([pool.address, tooMuch], { account: liquidator.account });

      await expectRevert(
        pool.write.liquidate(
          [borrower.account.address, debtToken.address, collateralToken.address, tooMuch],
          { account: liquidator.account }
        ),
        "ExceedsCloseFactor"
      );
    });
  });

  describe("Debt decreases after liquidation", function () {
    it("borrowedAmount is strictly less after liquidation", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 500n * WAD, max: 2000n * WAD }),
          fc.bigInt({ min: 300n * WAD, max: 1200n * WAD }),
          fc.bigInt({ min: 1n * WAD, max: 600n * WAD }),
          async (depositAmt, borrowAmt, repayAmt) => {
            const maxBorrow = (depositAmt * COLLATERAL_FACTOR) / WAD;
            if (borrowAmt > maxBorrow || repayAmt > borrowAmt) return;
            const r = await liquidateWithParams(depositAmt, borrowAmt, repayAmt);
            if (!r) return;
            expect(r.posAfter.borrowedAmount < r.borrowAmt).to.equal(true);
          }
        ),
        { numRuns: 5 }
      );
    });
  });
});
