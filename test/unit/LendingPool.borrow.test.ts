import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n; // $2000 with 8 decimals
const INITIAL_MINT = 100_000n * WAD;
const MAX_UINT256 = 2n ** 256n - 1n;

async function increaseTime(seconds: number) {
  await hre.network.provider.send("evm_increaseTime", [seconds]);
  await hre.network.provider.send("evm_mine");
}

async function expectRevert(promise: Promise<any>, errorSig: string) {
  try {
    await promise;
    expect.fail("Expected revert but call succeeded");
  } catch (e: any) {
    expect(e.message).to.include(errorSig);
  }
}

describe("LendingPool — Borrow", function () {
  let pool: any;
  let token: any;
  let ethFeed: any;
  let rateModel: any;
  let oracle: any;
  let walletClients: any[];
  let owner: any;
  let user: any;

  async function deployFixture() {
    walletClients = await hre.viem.getWalletClients();
    owner = walletClients[0];
    user = walletClients[1];

    token = await hre.viem.deployContract("MockERC20", ["Mock Token", "MTK", 18]);
    ethFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);

    oracle = await hre.viem.deployContract("PriceOracle");

    rateModel = await hre.viem.deployContract("InterestRateModel", [
      (2n * WAD) / 100n,
      (10n * WAD) / 100n,
      (50n * WAD) / 100n,
      (8n * WAD) / 10n,
    ]);

    pool = await hre.viem.deployContract("LendingPool", [
      owner.account.address,
      rateModel.address,
      oracle.address,
    ]);

    // Configure the oracle feed for the token
    await oracle.write.setAssetFeed([token.address, ethFeed.address, 0n]);

    // collateralFactor=75%, liquidationThreshold=80%, liquidationBonus=5%
    await pool.write.addMarket([
      token.address,
      ethFeed.address,
      75n * WAD / 100n,
      80n * WAD / 100n,
      5n * WAD / 100n,
    ]);

    await token.write.mint([user.account.address, INITIAL_MINT]);
  }

  beforeEach(async function () {
    await deployFixture();
  });

  describe("borrow — happy path", function () {
    it("should borrow tokens against collateral", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 500n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(depositAmount);
      expect(pos.borrowedAmount).to.equal(borrowAmount);
    });

    it("should update market totalBorrowed", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 500n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalBorrowed).to.equal(borrowAmount);
    });

    it("should transfer tokens from pool to borrower", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 200n * WAD;
      const balanceBefore = await token.read.balanceOf([user.account.address]);
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });
      const balanceAfter = await token.read.balanceOf([user.account.address]);

      expect(balanceAfter - balanceBefore).to.equal(borrowAmount);
    });

    it("should set borrowIndexAtDeposit on first borrow", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 100n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowIndexAtDeposit).to.equal(WAD);
    });

    it("should allow borrow up to max LTV (75%)", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const maxBorrow = 750n * WAD;
      await pool.write.borrow([token.address, maxBorrow], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(maxBorrow);
    });
  });

  describe("borrow — reverts", function () {
    it("should revert on zero amount", async function () {
      await expectRevert(
        pool.write.borrow([token.address, 0n], { account: user.account }),
        "ZeroAmount"
      );
    });

    it("should revert for non-existent market", async function () {
      const fakeAsset = "0x" + "ff".repeat(20);
      await expectRevert(
        pool.write.borrow([fakeAsset, 100n * WAD], { account: user.account }),
        "MarketNotFound"
      );
    });

    it("should revert when health factor would be below 1", async function () {
      const depositAmount = 100n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      // HF = (100 * 0.80) / 81 = 0.987... < 1
      const tooMuch = 81n * WAD;
      await expectRevert(
        pool.write.borrow([token.address, tooMuch], { account: user.account }),
        "HealthFactorBelowOne"
      );
    });

    it("should revert when market is paused", async function () {
      await pool.write.pause({ account: owner.account });

      await expectRevert(
        pool.write.borrow([token.address, 100n * WAD], { account: user.account }),
        "EnforcedPause"
      );
    });
  });

  describe("borrow — interest accrual", function () {
    it("should accrue interest over time (borrowIndex increases)", async function () {
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const marketBefore = await pool.read.getMarket([token.address]);
      expect(marketBefore.borrowIndex).to.equal(WAD);

      // Advance time by 30 days
      await increaseTime(30 * 24 * 60 * 60);

      // Refresh feed timestamp to avoid staleness
      await ethFeed.write.updateAnswer([MOCK_ETH_PRICE]);

      // Trigger interest accrual by depositing
      const smallDeposit = 1n * WAD;
      await token.write.approve([pool.address, smallDeposit], { account: user.account });
      await pool.write.deposit([token.address, smallDeposit], { account: user.account });

      // Check borrow index has increased
      const marketAfter = await pool.read.getMarket([token.address]);
      expect(marketAfter.borrowIndex > WAD).to.equal(true);
    });

    it("should update borrowIndex after interest accrual", async function () {
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const marketBefore = await pool.read.getMarket([token.address]);
      expect(marketBefore.borrowIndex).to.equal(WAD);

      await increaseTime(30 * 24 * 60 * 60); // 30 days

      // Refresh feed timestamp
      await ethFeed.write.updateAnswer([MOCK_ETH_PRICE]);

      const smallDeposit = 1n * WAD;
      await token.write.approve([pool.address, smallDeposit], { account: user.account });
      await pool.write.deposit([token.address, smallDeposit], { account: user.account });

      const marketAfter = await pool.read.getMarket([token.address]);
      expect(marketAfter.borrowIndex > WAD).to.equal(true);
    });

    it("should accrue interest on subsequent borrows", async function () {
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrow1 = 1000n * WAD;
      await pool.write.borrow([token.address, borrow1], { account: user.account });

      // Advance time by 30 days
      await increaseTime(30 * 24 * 60 * 60);

      // Refresh feed timestamp to avoid stale price
      await ethFeed.write.updateAnswer([MOCK_ETH_PRICE]);

      // Second borrow triggers interest accrual on first debt
      const borrow2 = 500n * WAD;
      await pool.write.borrow([token.address, borrow2], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      // Total debt should be > borrow1 + borrow2 due to accrued interest
      expect(pos.borrowedAmount > borrow1 + borrow2).to.equal(true);
    });
  });

  describe("borrow — view functions", function () {
    it("getBorrowRate returns correct rate", async function () {
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const rate = await pool.read.getBorrowRate([token.address]);
      expect(rate > 0n).to.equal(true);
    });

    it("getBorrowRate returns 0 when no supplies", async function () {
      const rate = await pool.read.getBorrowRate([token.address]);
      expect(rate).to.equal(0n);
    });

    it("getSupplyRate returns 0 (v1)", async function () {
      const rate = await pool.read.getSupplyRate([token.address]);
      expect(rate).to.equal(0n);
    });

    it("getHealthFactor returns max uint when no borrows", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const [hf] = await pool.read.getHealthFactor([user.account.address]);
      expect(hf).to.equal(MAX_UINT256);
    });

    it("getHealthFactor returns correct value with borrows", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 500n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      const [hf, collateralUsd, borrowUsd] = await pool.read.getHealthFactor([
        user.account.address,
      ]);
      expect(hf > 0n).to.equal(true);
      expect(collateralUsd > 0n).to.equal(true);
      expect(borrowUsd > 0n).to.equal(true);
    });
  });
});
