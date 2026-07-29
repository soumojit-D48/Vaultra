import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n;
const INITIAL_MINT = 100_000n * WAD;

async function increaseTime(seconds: number) {
  await hre.network.provider.send("evm_increaseTime", [seconds]);
  await hre.network.provider.send("evm_mine");
}

describe("LendingPool — Lifecycle", function () {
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

  describe("full lifecycle without interest", function () {
    it("deposit -> borrow -> repay -> withdraw", async function () {
      // 1. Deposit
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      let pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(depositAmount);
      expect(pos.borrowedAmount).to.equal(0n);

      // 2. Borrow
      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(borrowAmount);

      // 3. Repay
      await token.write.approve([pool.address, borrowAmount], { account: user.account });
      await pool.write.repay([token.address, borrowAmount], { account: user.account });

      pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(0n);

      // 4. Withdraw all
      await pool.write.withdraw([token.address, depositAmount], { account: user.account });

      pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(0n);

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(0n);
      expect(market.totalBorrowed).to.equal(0n);
    });
  });

  describe("full lifecycle with interest accrual", function () {
    it("deposit -> borrow -> time passes -> repay (with interest) -> withdraw remainder", async function () {
      // 1. Deposit
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      // 2. Borrow
      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // 3. Advance time by 30 days
      await increaseTime(30 * 24 * 60 * 60);
      await ethFeed.write.updateAnswer([MOCK_ETH_PRICE]);

      // 4. Trigger accrual
      await token.write.approve([pool.address, 1n], { account: user.account });
      await pool.write.deposit([token.address, 1n], { account: user.account });

      // 5. Check that borrow index increased
      const market = await pool.read.getMarket([token.address]);
      expect(market.borrowIndex > WAD).to.equal(true);

      // 6. Repay the debt (overpay to handle interest)
      const userBalance = await token.read.balanceOf([user.account.address]);
      await token.write.approve([pool.address, userBalance], { account: user.account });
      await pool.write.repay([token.address, userBalance], { account: user.account });

      // 7. Check position is fully repaid
      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount).to.equal(0n);

      // 8. Withdraw remaining collateral
      const posDeposit = await pool.read.getPosition([user.account.address, token.address]);
      // posDeposit.deposited should still be 10000n * WAD + 1n (the small trigger deposit)
      expect(posDeposit.deposited > 0n).to.equal(true);

      await pool.write.withdraw([token.address, posDeposit.deposited], {
        account: user.account,
      });

      const posFinal = await pool.read.getPosition([user.account.address, token.address]);
      expect(posFinal.deposited).to.equal(0n);
      expect(posFinal.borrowedAmount).to.equal(0n);
    });
  });

  describe("partial repay and withdraw cycles", function () {
    it("deposit -> borrow -> partial repay -> partial withdraw -> verify health", async function () {
      // 1. Deposit 10,000
      const depositAmount = 10_000n * WAD;
      await token.write.approve([pool.address, depositAmount], { account: user.account });
      await pool.write.deposit([token.address, depositAmount], { account: user.account });

      // 2. Borrow 5,000
      const borrowAmount = 5000n * WAD;
      await pool.write.borrow([token.address, borrowAmount], { account: user.account });

      // 3. Partial repay 2,000
      const repayAmount = 2000n * WAD;
      await token.write.approve([pool.address, repayAmount], { account: user.account });
      await pool.write.repay([token.address, repayAmount], { account: user.account });

      let pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.borrowedAmount > 0n).to.equal(true);
      expect(pos.borrowedAmount < borrowAmount).to.equal(true);

      // 4. Partial withdraw 1,000
      const withdrawAmount = 1000n * WAD;
      await pool.write.withdraw([token.address, withdrawAmount], { account: user.account });

      pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(depositAmount - withdrawAmount);

      // 5. Check health factor is still healthy
      const [hf] = await pool.read.getHealthFactor([user.account.address]);
      expect(hf >= WAD).to.equal(true);
    });
  });

  describe("multi-user lifecycle", function () {
    it("two users deposit, borrow, and interact with the same market", async function () {
      const user2 = walletClients[2];
      await token.write.mint([user2.account.address, INITIAL_MINT]);

      // User 1: Deposit 10,000
      await token.write.approve([pool.address, 10_000n * WAD], { account: user.account });
      await pool.write.deposit([token.address, 10_000n * WAD], { account: user.account });

      // User 2: Deposit 20,000
      await token.write.approve([pool.address, 20_000n * WAD], { account: user2.account });
      await pool.write.deposit([token.address, 20_000n * WAD], { account: user2.account });

      // Market totalSupplied = 30,000
      let market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(30_000n * WAD);

      // User 1: Borrow 5,000
      await pool.write.borrow([token.address, 5000n * WAD], { account: user.account });

      // User 2: Borrow 10,000
      await pool.write.borrow([token.address, 10_000n * WAD], { account: user2.account });

      // Market totalBorrowed = 15,000
      market = await pool.read.getMarket([token.address]);
      expect(market.totalBorrowed).to.equal(15_000n * WAD);

      // User 1: Repay 3,000
      await token.write.approve([pool.address, 3000n * WAD], { account: user.account });
      await pool.write.repay([token.address, 3000n * WAD], { account: user.account });

      // User 2: Repay 5,000
      await token.write.approve([pool.address, 5000n * WAD], { account: user2.account });
      await pool.write.repay([token.address, 5000n * WAD], { account: user2.account });

      // Market totalBorrowed = 7,000
      market = await pool.read.getMarket([token.address]);
      expect(market.totalBorrowed).to.equal(7_000n * WAD);

      // User 1: Withdraw 5,000
      await pool.write.withdraw([token.address, 5000n * WAD], { account: user.account });

      // User 2: Withdraw 10,000
      await pool.write.withdraw([token.address, 10_000n * WAD], { account: user2.account });

      // Check positions
      const pos1 = await pool.read.getPosition([user.account.address, token.address]);
      const pos2 = await pool.read.getPosition([user2.account.address, token.address]);

      expect(pos1.deposited).to.equal(5000n * WAD); // 10k - 5k
      expect(pos2.deposited).to.equal(10_000n * WAD); // 20k - 10k
    });
  });
});
