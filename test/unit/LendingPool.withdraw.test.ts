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

describe("LendingPool — Withdraw", function () {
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

  beforeEach(async function () {
    await deployFixture();
  });

  describe("withdraw — happy path", function () {
    it("should withdraw deposited tokens", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const withdrawAmount = 500n * WAD;
      const balanceBefore = await token.read.balanceOf([user.account.address]);
      await pool.write.withdraw([token.address, withdrawAmount], { account: user.account });
      const balanceAfter = await token.read.balanceOf([user.account.address]);

      expect(balanceAfter - balanceBefore).to.equal(withdrawAmount);
    });

    it("should update position deposited balance", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const withdrawAmount = 300n * WAD;
      await pool.write.withdraw([token.address, withdrawAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(depositAmount - withdrawAmount);
    });

    it("should update market totalSupplied", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const withdrawAmount = 400n * WAD;
      await pool.write.withdraw([token.address, withdrawAmount], { account: user.account });

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(depositAmount - withdrawAmount);
    });

    it("should allow full withdrawal with no debt", async function () {
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      await pool.write.withdraw([token.address, depositAmount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(0n);

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(0n);
    });

    it("should allow partial withdrawal with borrows (if HF stays >= 1)", async function () {
      // Deposit 1000, borrow 500 (50% LTV, well within 75% collateral factor)
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 500n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // Withdraw 100 (leaves 900 deposited, HF still healthy)
      await pool.write.withdraw([token.address, 100n * WAD], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(900n * WAD);
    });
  });

  describe("withdraw — reverts", function () {
    it("should revert on zero amount", async function () {
      await expectRevert(
        pool.write.withdraw([token.address, 0n], { account: user.account }),
        "ZeroAmount"
      );
    });

    it("should revert for non-existent market", async function () {
      const fakeAsset = "0x" + "ff".repeat(20);
      await expectRevert(
        pool.write.withdraw([fakeAsset, 100n * WAD], { account: user.account }),
        "MarketNotFound"
      );
    });

    it("should revert when withdrawing more than deposited", async function () {
      const depositAmount = 100n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      await expectRevert(
        pool.write.withdraw([token.address, 200n * WAD], { account: user.account }),
        "InsufficientDeposit"
      );
    });

    it("should revert when withdrawal would put HF below 1", async function () {
      // Deposit 100, borrow 75 (at 80% liq threshold: HF = 100*0.8/75 = 1.066)
      const depositAmount = 100n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 75n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // Max safe withdrawal: 100 - 75/0.8 = 6.25. Withdrawing 7 gives HF = 93*0.8/75 = 0.992 < 1
      await expectRevert(
        pool.write.withdraw([token.address, 7n * WAD], { account: user.account }),
        "HealthFactorBelowOne"
      );
    });

    it("should revert when market is paused", async function () {
      const depositAmount = 100n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      await pool.write.pause({ account: owner.account });

      await expectRevert(
        pool.write.withdraw([token.address, 50n * WAD], { account: user.account }),
        "EnforcedPause"
      );
    });
  });

  describe("withdraw — health factor enforcement", function () {
    it("should allow withdrawal that keeps HF >= 1", async function () {
      // Deposit 1000, borrow 400 (40% LTV)
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 400n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // Withdraw up to the limit — should succeed
      // At 80% liq threshold: max collateral = borrow / threshold * WAD = 400 / 0.8 = 500
      // So can withdraw 1000 - 500 = 500
      await pool.write.withdraw([token.address, 500n * WAD], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(500n * WAD);
    });

    it("should revert at boundary (HF would be exactly < 1)", async function () {
      // Deposit 1000, borrow 400 (40% LTV)
      const depositAmount = 1000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      const borrowAmount = 400n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // Withdraw 501 would leave 499 deposited, HF = 499*0.8/400 = 0.998 < 1
      await expectRevert(
        pool.write.withdraw([token.address, 501n * WAD], { account: user.account }),
        "HealthFactorBelowOne"
      );
    });
  });
});
