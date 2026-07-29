import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const MOCK_ETH_PRICE = 2000_00000000n; // $2000 with 8 decimals
const MOCK_USDC_PRICE = 1_00000000n; // $1 with 8 decimals
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const MOCK_WETH = "0x" + "11".repeat(20);
const MOCK_USDC = "0x" + "22".repeat(20);
const MOCK_UNK = "0x" + "33".repeat(20);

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

describe("PriceOracle", function () {
  let oracle: any;
  let ethFeed: any;
  let usdcFeed: any;
  let walletClients: any[];

  async function deployFixture() {
    walletClients = await hre.viem.getWalletClients();

    ethFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);
    usdcFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_USDC_PRICE]);
    oracle = await hre.viem.deployContract("PriceOracle");
  }

  beforeEach(async function () {
    await deployFixture();

    await oracle.write.setAssetFeed([MOCK_WETH, ethFeed.address, 0n]);
    await oracle.write.setAssetFeed([MOCK_USDC, usdcFeed.address, 0n]);
  });

  // ─── Admin Functions ───

  describe("setAssetFeed", function () {
    it("should add a new asset feed", async function () {
      const feedAddr = await oracle.read.getPriceFeed([MOCK_WETH]);
      expect(feedAddr.toLowerCase()).to.equal(ethFeed.address.toLowerCase());
    });

    it("should track supported assets", async function () {
      const assets = await oracle.read.getSupportedAssets();
      expect(assets.length).to.equal(2);
    });

    it("should set custom staleness threshold", async function () {
      const threshold = await oracle.read.getStalenessThreshold([MOCK_WETH]);
      expect(threshold).to.equal(3600n);
    });

    it("should reject zero address asset", async function () {
      const newFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);
      await expectRevert(
        oracle.write.setAssetFeed([ZERO_ADDRESS, newFeed.address, 0n]),
        "FeedNotConfigured"
      );
    });

    it("should reject zero address feed", async function () {
      await expectRevert(
        oracle.write.setAssetFeed([MOCK_UNK, ZERO_ADDRESS, 0n]),
        "FeedNotConfigured"
      );
    });

    it("should reject non-owner", async function () {
      const newFeed = await hre.viem.deployContract("MockV3Aggregator", [8, MOCK_ETH_PRICE]);
      await expectRevert(
        oracle.write.setAssetFeed([MOCK_UNK, newFeed.address, 0n], { account: walletClients[1].account }),
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("removeAssetFeed", function () {
    it("should remove a feed", async function () {
      await oracle.write.removeAssetFeed([MOCK_USDC]);
      const feed = await oracle.read.getPriceFeed([MOCK_USDC]);
      expect(feed).to.equal(ZERO_ADDRESS);
    });

    it("should remove from supported assets", async function () {
      await oracle.write.removeAssetFeed([MOCK_USDC]);
      const assets = await oracle.read.getSupportedAssets();
      expect(assets.length).to.equal(1);
    });

    it("should revert for unsupported asset", async function () {
      await expectRevert(
        oracle.write.removeAssetFeed([MOCK_UNK]),
        "AssetNotSupported"
      );
    });
  });

  describe("setStalenessThreshold", function () {
    it("should update the threshold", async function () {
      await oracle.write.setStalenessThreshold([MOCK_WETH, 7200n]);
      const threshold = await oracle.read.getStalenessThreshold([MOCK_WETH]);
      expect(threshold).to.equal(7200n);
    });

    it("should revert for unsupported asset", async function () {
      await expectRevert(
        oracle.write.setStalenessThreshold([MOCK_UNK, 7200n]),
        "AssetNotSupported"
      );
    });
  });

  // ─── getAssetPrice ───

  describe("getAssetPrice", function () {
    it("should return correct price for ETH", async function () {
      const [price, updatedAt] = await oracle.read.getAssetPrice([MOCK_WETH]);
      expect(price).to.equal(MOCK_ETH_PRICE);
      expect(updatedAt > 0n).to.equal(true);
    });

    it("should return correct price for USDC", async function () {
      const [price] = await oracle.read.getAssetPrice([MOCK_USDC]);
      expect(price).to.equal(MOCK_USDC_PRICE);
    });

    it("should revert for unsupported asset", async function () {
      await expectRevert(
        oracle.read.getAssetPrice([MOCK_UNK]),
        "FeedNotConfigured"
      );
    });

    it("should revert on stale price", async function () {
      await increaseTime(3601);
      await expectRevert(
        oracle.read.getAssetPrice([MOCK_WETH]),
        "StalePrice"
      );
    });

    it("should accept fresh price within threshold", async function () {
      await increaseTime(1800);
      const [price] = await oracle.read.getAssetPrice([MOCK_WETH]);
      expect(price).to.equal(MOCK_ETH_PRICE);
    });

    it("should revert on negative price", async function () {
      await ethFeed.write.updateAnswer([-1n]);
      await expectRevert(
        oracle.read.getAssetPrice([MOCK_WETH]),
        "NegativePrice"
      );
    });

    it("should revert on zero price", async function () {
      await ethFeed.write.updateAnswer([0n]);
      await expectRevert(
        oracle.read.getAssetPrice([MOCK_WETH]),
        "ZeroPrice"
      );
    });
  });

  // ─── getAssetsPrices (batch) ───

  describe("getAssetsPrices", function () {
    it("should return prices for multiple assets", async function () {
      const [prices, updatedAts] = await oracle.read.getAssetsPrices([[MOCK_WETH, MOCK_USDC]]);
      expect(prices.length).to.equal(2);
      expect(prices[0]).to.equal(MOCK_ETH_PRICE);
      expect(prices[1]).to.equal(MOCK_USDC_PRICE);
      expect(updatedAts[0] > 0n).to.equal(true);
      expect(updatedAts[1] > 0n).to.equal(true);
    });

    it("should revert if any asset is stale", async function () {
      await increaseTime(3601);
      await expectRevert(
        oracle.read.getAssetsPrices([[MOCK_WETH, MOCK_USDC]]),
        "StalePrice"
      );
    });

    it("should revert if any asset is unsupported", async function () {
      await expectRevert(
        oracle.read.getAssetsPrices([[MOCK_WETH, MOCK_UNK]]),
        "FeedNotConfigured"
      );
    });
  });

  // ─── isPriceStale ───

  describe("isPriceStale", function () {
    it("should return false for fresh price", async function () {
      const stale = await oracle.read.isPriceStale([MOCK_WETH]);
      expect(stale).to.equal(false);
    });

    it("should return true for stale price", async function () {
      await increaseTime(3601);
      const stale = await oracle.read.isPriceStale([MOCK_WETH]);
      expect(stale).to.equal(true);
    });

    it("should return false for unsupported asset (no feed)", async function () {
      const stale = await oracle.read.isPriceStale([MOCK_UNK]);
      expect(stale).to.equal(false);
    });

    it("should respect custom staleness threshold", async function () {
      await oracle.write.setStalenessThreshold([MOCK_WETH, 60n]);
      await increaseTime(61);
      const stale = await oracle.read.isPriceStale([MOCK_WETH]);
      expect(stale).to.equal(true);
    });
  });

  // ─── Custom staleness threshold ───

  describe("custom staleness threshold", function () {
    it("should use custom threshold for staleness check", async function () {
      await oracle.write.setStalenessThreshold([MOCK_WETH, 60n]);

      await increaseTime(30);
      const [price] = await oracle.read.getAssetPrice([MOCK_WETH]);
      expect(price).to.equal(MOCK_ETH_PRICE);

      await increaseTime(31);
      await expectRevert(
        oracle.read.getAssetPrice([MOCK_WETH]),
        "StalePrice"
      );
    });
  });
});
