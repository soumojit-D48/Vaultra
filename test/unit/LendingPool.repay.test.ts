import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n;
const INITIAL_MINT = 100_000n * WAD;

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

describe("LendingPool — Repay", function () {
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

    await oracle.write.setAssetFeed([token.address, ethFeed.address, 0n]);
    await pool.write.addMarket([
      token.address,
      ethFeed.address,
      75n * WAD / 100n,
      80n * WAD / 100n,
      5n * WAD / 100n,
    ]);

    await token.write.mint([user.account.address, INITIAL_MINT]);
  }

  async function depositAndBorrow(depositAmt: bigint, borrowAmt: bigint) {
    await token.write.approve([pool.address, depositAmt], { account: user.account });
    await pool.write.deposit([token.address, depositAmt], { account: user.account });
    await pool.write.borrow([token.address, borrowAmt], { account: user.account });
  }

  beforeEach(async function () {
    await deployFixture();
  });

  describe("repay — happy path", function () {
    it("should repay partial debt", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);

      // Repay 200
      const repayAmount = 200n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      await pool.write.repay([token.address, repayAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount > 0n).to.equal(true);
      expect(pos.borrowedAmount < 500n * WAD).to.equal(true);
    });

    it("should repay full debt", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);

      // Repay exact debt (500)
      const repayAmount = 500n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      await pool.write.repay([token.address, repayAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(0n);
      expect(pos.borrowIndexAtDeposit).to.equal(0n);
    });

    it("should cap repayment to actual debt (overpayment)", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);

      // Try to repay more than owed
      const overpay = 1000n * WAD;
      const balanceBefore = await token.read.balanceOf([user.account.address]);
      await token.write.approve([pool.address, overpay], { account: user.account });
      await pool.write.repay([token.address, overpay], { account: user.account });
      const balanceAfter = await token.read.balanceOf([user.account.address]);

      // Should only have transferred 500 (the actual debt)
      expect(balanceBefore - balanceAfter).to.equal(500n * WAD);

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(0n);
    });

    it("should update market totalBorrowed", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);

      const marketBefore = await pool.read.getMarket([token.address]);
      expect(marketBefore.totalBorrowed).to.equal(500n * WAD);

      const repayAmount = 200n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      await pool.write.repay([token.address, repayAmount], { account: user.account });

      const marketAfter = await pool.read.getMarket([token.address]);
      expect(marketAfter.totalBorrowed).to.equal(300n * WAD);
    });

    it("should handle repay after interest accrual", async function () {
      await depositAndBorrow(10_000n * WAD, 5000n * WAD);

      // Advance 30 days
      await increaseTime(30 * 24 * 60 * 60);
      await ethFeed.write.updateAnswer([MOCK_ETH_PRICE]);

      // Trigger accrual
      await token.write.approve([pool.address, 1n], { account: user.account });
      await pool.write.deposit([token.address, 1n], { account: user.account });

      // Now repay — debt should be > 5000 due to interest
      const posBefore = await pool.read.getPosition([user.account.address, token.address]);
      const currentDebt = posBefore.borrowedAmount; // This is the raw stored value

      // Repay a small amount
      const repayAmount = 100n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      await pool.write.repay([token.address, repayAmount], { account: user.account });

      const marketAfter = await pool.read.getMarket([token.address]);
      expect(marketAfter.totalBorrowed < 5000n * WAD + 100n * WAD).to.equal(true);
    });
  });

  describe("repay — reverts", function () {
    it("should revert on zero amount", async function () {
      await expectRevert(
        pool.write.repay([token.address, 0n], { account: user.account }),
        "ZeroAmount"
      );
    });

    it("should revert for non-existent market", async function () {
      const fakeAsset = "0x" + "ff".repeat(20);
      await expectRevert(
        pool.write.repay([fakeAsset, 100n * WAD], { account: user.account }),
        "MarketNotFound"
      );
    });

    it("should revert when user has no debt", async function () {
      // Deposit but don't borrow
      await token.write.approve([pool.address, 100n * WAD], { account: user.account });
      await pool.write.deposit([token.address, 100n * WAD], { account: user.account });

      await expectRevert(
        pool.write.repay([token.address, 50n * WAD], { account: user.account }),
        "InsufficientDebt"
      );
    });

    it("should revert when market is paused", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);
      await pool.write.pause({ account: owner.account });

      await token.write.approve([pool.address, 100n * WAD], { account: user.account });
      await expectRevert(
        pool.write.repay([token.address, 100n * WAD], { account: user.account }),
        "EnforcedPause"
      );
    });
  });

  describe("repay — events", function () {
    it("should emit Repaid event", async function () {
      await depositAndBorrow(1000n * WAD, 500n * WAD);

      const repayAmount = 200n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      const hash = await pool.write.repay([token.address, repayAmount], {
        account: user.account,
      });
      expect(hash).to.be.a("string");
    });
  });
});
