import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n;

async function expectRevert(promise: Promise<any>, errorSig: string) {
  try {
    await promise;
    expect.fail("Expected revert but call succeeded");
  } catch (e: any) {
    expect(e.message).to.include(errorSig);
  }
}

describe("LendingPool — Admin", function () {
  let pool: any;
  let token: any;
  let ethFeed: any;
  let rateModel: any;
  let oracle: any;
  let walletClients: any[];
  let owner: any;
  let nonOwner: any;

  async function deployFixture() {
    walletClients = await hre.viem.getWalletClients();
    owner = walletClients[0];
    nonOwner = walletClients[1];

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
  }

  beforeEach(async function () {
    await deployFixture();
  });

  // ─── Constructor ───

  describe("constructor", function () {
    it("should set owner correctly", async function () {
      const contractOwner = await pool.read.owner();
      expect(contractOwner.toLowerCase()).to.equal(owner.account.address.toLowerCase());
    });

    it("should set interestRateModel", async function () {
      const model = await pool.read.interestRateModel();
      expect(model.toLowerCase()).to.equal(rateModel.address.toLowerCase());
    });

    it("should set priceOracle", async function () {
      const oracleAddr = await pool.read.priceOracle();
      expect(oracleAddr.toLowerCase()).to.equal(oracle.address.toLowerCase());
    });

    it("should set closeFactor to 50%", async function () {
      const cf = await pool.read.closeFactor();
      expect(cf).to.equal(500000000000000000n);
    });

    it("should set maxMarkets to 10", async function () {
      const mm = await pool.read.maxMarkets();
      expect(mm).to.equal(10n);
    });
  });

  // ─── addMarket ───

  describe("addMarket", function () {
    it("should add a market", async function () {
      await pool.write.addMarket([
        token.address,
        ethFeed.address,
        75n * WAD / 100n,
        80n * WAD / 100n,
        5n * WAD / 100n,
      ]);

      const market = await pool.read.getMarket([token.address]);
      expect(market.asset.toLowerCase()).to.equal(token.address.toLowerCase());
      expect(market.collateralFactor).to.equal(75n * WAD / 100n);
      expect(market.liquidationThreshold).to.equal(80n * WAD / 100n);
      expect(market.liquidationBonus).to.equal(5n * WAD / 100n);
      expect(market.isActive).to.equal(true);
      expect(market.borrowIndex).to.equal(WAD);
    });

    it("should track supported assets", async function () {
      await pool.write.addMarket([
        token.address,
        ethFeed.address,
        75n * WAD / 100n,
        80n * WAD / 100n,
        5n * WAD / 100n,
      ]);

      const assets = await pool.read.getSupportedAssets();
      expect(assets.length).to.equal(1);
      expect(assets[0].toLowerCase()).to.equal(token.address.toLowerCase());
    });

    it("should reject duplicate market", async function () {
      await pool.write.addMarket([
        token.address,
        ethFeed.address,
        75n * WAD / 100n,
        80n * WAD / 100n,
        5n * WAD / 100n,
      ]);

      await expectRevert(
        pool.write.addMarket([
          token.address,
          ethFeed.address,
          75n * WAD / 100n,
          80n * WAD / 100n,
          5n * WAD / 100n,
        ]),
        "MarketAlreadyExists"
      );
    });

    it("should reject non-owner", async function () {
      await expectRevert(
        pool.write.addMarket(
          [
            token.address,
            ethFeed.address,
            75n * WAD / 100n,
            80n * WAD / 100n,
            5n * WAD / 100n,
          ],
          { account: nonOwner.account }
        ),
        "OwnableUnauthorizedAccount"
      );
    });

    it("should reject when maxMarkets reached", async function () {
      // Fill up to maxMarkets (10)
      for (let i = 0; i < 10; i++) {
        const t = await hre.viem.deployContract("MockERC20", [`Token${i}`, `T${i}`, 18]);
        const f = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);
        await pool.write.addMarket([
          t.address,
          f.address,
          75n * WAD / 100n,
          80n * WAD / 100n,
          5n * WAD / 100n,
        ]);
      }

      const extra = await hre.viem.deployContract("MockERC20", ["Extra", "EXT", 18]);
      const extraFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);

      await expectRevert(
        pool.write.addMarket([
          extra.address,
          extraFeed.address,
          75n * WAD / 100n,
          80n * WAD / 100n,
          5n * WAD / 100n,
        ]),
        "MarketAlreadyExists"
      );
    });
  });

  // ─── pause / unpause ───

  describe("pause / unpause", function () {
    it("should pause the protocol", async function () {
      await pool.write.pause({ account: owner.account });
      expect(await pool.read.paused()).to.equal(true);
    });

    it("should unpause the protocol", async function () {
      await pool.write.pause({ account: owner.account });
      await pool.write.unpause({ account: owner.account });
      expect(await pool.read.paused()).to.equal(false);
    });

    it("should reject pause from non-owner", async function () {
      await expectRevert(
        pool.write.pause({ account: nonOwner.account }),
        "OwnableUnauthorizedAccount"
      );
    });

    it("should reject unpause from non-owner", async function () {
      await pool.write.pause({ account: owner.account });
      await expectRevert(
        pool.write.unpause({ account: nonOwner.account }),
        "OwnableUnauthorizedAccount"
      );
    });
  });

  // ─── getMarket / getPosition ───

  describe("getMarket", function () {
    it("should revert for non-existent market", async function () {
      const fakeAsset = "0x" + "ff".repeat(20);
      await expectRevert(pool.read.getMarket([fakeAsset]), "MarketNotFound");
    });
  });

  describe("getPosition", function () {
    it("should return zero position for user with no interaction", async function () {
      const fakeUser = "0x" + "aa".repeat(20);
      const pos = await pool.read.getPosition([fakeUser, token.address]);
      expect(pos.deposited).to.equal(0n);
      expect(pos.borrowedAmount).to.equal(0n);
      expect(pos.borrowIndexAtDeposit).to.equal(0n);
    });
  });
});
