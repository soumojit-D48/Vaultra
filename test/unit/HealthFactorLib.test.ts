import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n; // 1e18
const MAX_UINT256 = 2n ** 256n - 1n;

describe("HealthFactorLib", function () {
  let helper: Awaited<ReturnType<typeof deployHelper>>;

  async function deployHelper() {
    return await hre.viem.deployContract("LibraryTestHelper");
  }

  beforeEach(async function () {
    helper = await deployHelper();
  });

  describe("calculateHealthFactor", function () {
    it("should return max uint256 when borrow is zero", async function () {
      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        1000n * WAD,
        0n,
        80n * WAD / 100n,
      ]);
      expect(hf).to.equal(MAX_UINT256);
      expect(isHealthy).to.equal(true);
    });

    it("should return 0 when collateral is zero", async function () {
      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        0n,
        100n * WAD,
        80n * WAD / 100n,
      ]);
      expect(hf).to.equal(0n);
      expect(isHealthy).to.equal(false);
    });

    it("should calculate correct health factor", async function () {
      // collateral = 1000, borrow = 500, threshold = 0.8
      // HF = (1000 * 0.8) / 500 = 1.6
      const collateral = 1000n * WAD;
      const borrow = 500n * WAD;
      const threshold = 8n * WAD / 10n; // 0.8e18

      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        collateral,
        borrow,
        threshold,
      ]);
      expect(hf).to.equal(16n * WAD / 10n); // 1.6e18
      expect(isHealthy).to.equal(true);
    });

    it("should return exactly 1.0 when at the liquidation threshold", async function () {
      // collateral = 1000, borrow = 1000, threshold = 1.0
      // HF = (1000 * 1.0) / 1000 = 1.0
      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        1000n * WAD,
        1000n * WAD,
        WAD,
      ]);
      expect(hf).to.equal(WAD);
      expect(isHealthy).to.equal(true);
    });

    it("should detect unhealthy position", async function () {
      // collateral = 500, borrow = 1000, threshold = 0.8
      // HF = (500 * 0.8) / 1000 = 0.4
      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        500n * WAD,
        1000n * WAD,
        8n * WAD / 10n,
      ]);
      expect(hf).to.equal(4n * WAD / 10n); // 0.4e18
      expect(isHealthy).to.equal(false);
    });

    it("should handle small values correctly", async function () {
      const [hf, isHealthy] = await helper.read.calculateHealthFactor([
        1n,
        1n,
        WAD,
      ]);
      expect(hf).to.equal(WAD);
      expect(isHealthy).to.equal(true);
    });
  });

  describe("isLiquidatable", function () {
    it("should return true when HF < 1", async function () {
      expect(await helper.read.isLiquidatable([WAD - 1n])).to.equal(true);
    });

    it("should return false when HF == 1", async function () {
      expect(await helper.read.isLiquidatable([WAD])).to.equal(false);
    });

    it("should return false when HF > 1", async function () {
      expect(await helper.read.isLiquidatable([2n * WAD])).to.equal(false);
    });

    it("should return true when HF is 0", async function () {
      expect(await helper.read.isLiquidatable([0n])).to.equal(true);
    });
  });

  describe("calculateMaxBorrow", function () {
    it("should calculate max borrow at 75% collateral factor", async function () {
      // 1000 * 0.75 = 750
      const result = await helper.read.calculateMaxBorrow([
        1000n * WAD,
        75n * WAD / 100n,
      ]);
      expect(result).to.equal(750n * WAD);
    });

    it("should return 0 when collateral is 0", async function () {
      const result = await helper.read.calculateMaxBorrow([0n, 75n * WAD / 100n]);
      expect(result).to.equal(0n);
    });

    it("should return 0 when collateral factor is 0", async function () {
      const result = await helper.read.calculateMaxBorrow([1000n * WAD, 0n]);
      expect(result).to.equal(0n);
    });

    it("should handle 100% collateral factor", async function () {
      const result = await helper.read.calculateMaxBorrow([1000n * WAD, WAD]);
      expect(result).to.equal(1000n * WAD);
    });
  });

  describe("calculateCollateralValue", function () {
    it("should calculate value for 18-decimal token (e.g., WETH)", async function () {
      // 1 ETH at $2000 (Chainlink format: 200000000000 = 2000e8)
      const amount = WAD; // 1e18 (1 ETH)
      const priceUsd = 2000n * 10n ** 8n; // $2000 with 8 decimals
      const decimals = 18;

      const value = await helper.read.calculateCollateralValue([amount, priceUsd, decimals]);
      // Expected: 1e18 * 2000e8 = 2e23, divided by 1e(18-10) = 1e8 = 2000e18
      expect(value).to.equal(2000n * WAD);
    });

    it("should calculate value for 6-decimal token (e.g., USDC)", async function () {
      // 1000 USDC at $1
      const amount = 1000n * 10n ** 6n; // 1000e6
      const priceUsd = 1n * 10n ** 8n; // $1 with 8 decimals
      const decimals = 6;

      const value = await helper.read.calculateCollateralValue([amount, priceUsd, decimals]);
      expect(value).to.equal(1000n * WAD);
    });

    it("should return 0 for zero amount", async function () {
      const value = await helper.read.calculateCollateralValue([
        0n,
        2000n * 10n ** 8n,
        18,
      ]);
      expect(value).to.equal(0n);
    });
  });
});
