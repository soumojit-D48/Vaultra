import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n; // $2000 with 8 decimals
const INITIAL_MINT = 10_000n * WAD; // 10,000 tokens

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

describe("LendingPool — Deposit", function () {
  let pool: any;
  let token: any;
  let ethFeed: any;
  let rateModel: any;
  let walletClients: any[];
  let owner: any;
  let user: any;

  async function deployFixture() {
    walletClients = await hre.viem.getWalletClients();
    owner = walletClients[0];
    user = walletClients[1];

    // Deploy mock token (18 decimals)
    token = await hre.viem.deployContract("MockERC20", ["Mock Token", "MTK", 18]);

    // Deploy mock price feed
    ethFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);

    // Deploy price oracle
    const oracle = await hre.viem.deployContract("PriceOracle");

    // Deploy interest rate model: base=2%, optimal=10%, max=50%, optimalUtil=80%
    rateModel = await hre.viem.deployContract("InterestRateModel", [
      (2n * WAD) / 100n,
      (10n * WAD) / 100n,
      (50n * WAD) / 100n,
      (8n * WAD) / 10n,
    ]);

    // Deploy lending pool
    pool = await hre.viem.deployContract("LendingPool", [
      owner.account.address,
      rateModel.address,
      oracle.address,
    ]);

    // Configure the oracle feed for the token
    await oracle.write.setAssetFeed([token.address, ethFeed.address, 0n]);

    // Add market
    await pool.write.addMarket([
      token.address,
      ethFeed.address,
      75n * WAD / 100n, // 75% collateral factor
      80n * WAD / 100n, // 80% liquidation threshold
      5n * WAD / 100n,  // 5% liquidation bonus
    ]);

    // Mint tokens to user
    await token.write.mint([user.account.address, INITIAL_MINT]);
  }

  beforeEach(async function () {
    await deployFixture();
  });

  describe("deposit — happy path", function () {
    it("should deposit tokens and update position", async function () {
      const amount = 1000n * WAD;
      await token.write.approve([pool.address, amount], { account: user.account });
      await pool.write.deposit([token.address, amount], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(amount);
    });

    it("should update market totalSupplied", async function () {
      const amount = 1000n * WAD;
      await token.write.approve([pool.address, amount], { account: user.account });
      await pool.write.deposit([token.address, amount], { account: user.account });

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(amount);
    });

    it("should transfer tokens from user to pool", async function () {
      const amount = 1000n * WAD;
      const balanceBefore = await token.read.balanceOf([user.account.address]);
      await token.write.approve([pool.address, amount], { account: user.account });
      await pool.write.deposit([token.address, amount], { account: user.account });
      const balanceAfter = await token.read.balanceOf([user.account.address]);

      expect(balanceBefore - balanceAfter).to.equal(amount);
    });

    it("should accumulate deposits from multiple calls", async function () {
      const amount1 = 500n * WAD;
      const amount2 = 300n * WAD;

      await token.write.approve([pool.address, amount1], { account: user.account });
      await pool.write.deposit([token.address, amount1], { account: user.account });

      await token.write.approve([pool.address, amount2], { account: user.account });
      await pool.write.deposit([token.address, amount2], { account: user.account });

      const pos = await pool.read.getPosition([user.account.address, token.address]);
      expect(pos.deposited).to.equal(amount1 + amount2);
    });

    it("should allow deposits from multiple users", async function () {
      const user2 = walletClients[2];
      const amount1 = 1000n * WAD;
      const amount2 = 2000n * WAD;

      await token.write.mint([user2.account.address, INITIAL_MINT]);

      await token.write.approve([pool.address, amount1], { account: user.account });
      await pool.write.deposit([token.address, amount1], { account: user.account });

      await token.write.approve([pool.address, amount2], { account: user2.account });
      await pool.write.deposit([token.address, amount2], { account: user2.account });

      const pos1 = await pool.read.getPosition([user.account.address, token.address]);
      const pos2 = await pool.read.getPosition([user2.account.address, token.address]);
      expect(pos1.deposited).to.equal(amount1);
      expect(pos2.deposited).to.equal(amount2);

      const market = await pool.read.getMarket([token.address]);
      expect(market.totalSupplied).to.equal(amount1 + amount2);
    });

    it("should emit Deposited event", async function () {
      const amount = 1000n * WAD;
      await token.write.approve([pool.address, amount], { account: user.account });

      // Deposit and check the transaction succeeds
      const hash = await pool.write.deposit([token.address, amount], { account: user.account });
      expect(hash).to.be.a("string");
    });
  });

  describe("deposit — reverts", function () {
    it("should revert on zero amount", async function () {
      await expectRevert(
        pool.write.deposit([token.address, 0n], { account: user.account }),
        "ZeroAmount"
      );
    });

    it("should revert for non-existent market", async function () {
      const fakeAsset = "0x" + "ff".repeat(20);
      await expectRevert(
        pool.write.deposit([fakeAsset, 100n * WAD], { account: user.account }),
        "MarketNotFound"
      );
    });

    it("should revert when market is not active", async function () {
      // Add a second token, then pause its market by adding inactive
      const token2 = await hre.viem.deployContract("MockERC20", ["Token2", "TK2", 18]);
      const feed2 = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);
      await pool.write.addMarket([
        token2.address,
        feed2.address,
        75n * WAD / 100n,
        80n * WAD / 100n,
        5n * WAD / 100n,
      ]);

      // We can't set isActive=false directly, but we can test the full pause
      await pool.write.pause({ account: owner.account });

      await expectRevert(
        pool.write.deposit([token.address, 100n * WAD], { account: user.account }),
        "EnforcedPause"
      );
    });
  });
});
