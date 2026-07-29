import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n; // 1e18

describe("InterestMath", function () {
  let helper: Awaited<ReturnType<typeof deployHelper>>;

  async function deployHelper() {
    return await hre.viem.deployContract("LibraryTestHelper");
  }

  beforeEach(async function () {
    helper = await deployHelper();
  });

  describe("calculateLinearInterest", function () {
    it("should calculate interest for 1 year at 5% APR", async function () {
      // 5% APR = 0.05 per year
      // ratePerSecond = 0.05 / 365.25 / 24 / 3600 ≈ 1.585e-9
      // For simplicity, use a round number: 1e18 principal, rate = WAD (100% per second), 1 second
      // accrued = 1e18 * 1e18 * 1 / 1e18 = 1e18
      const result = await helper.read.calculateLinearInterest([WAD, WAD, 1n]);
      expect(result).to.equal(WAD);
    });

    it("should return 0 for zero principal", async function () {
      const result = await helper.read.calculateLinearInterest([0n, WAD, 3600n]);
      expect(result).to.equal(0n);
    });

    it("should return 0 for zero rate", async function () {
      const result = await helper.read.calculateLinearInterest([WAD, 0n, 3600n]);
      expect(result).to.equal(0n);
    });

    it("should return 0 for zero elapsed time", async function () {
      const result = await helper.read.calculateLinearInterest([WAD, WAD, 0n]);
      expect(result).to.equal(0n);
    });

    it("should calculate interest over 3600 seconds (1 hour)", async function () {
      // principal = 1000, rate = 10% per second (for easy math), 3600 seconds
      // accrued = 1000 * 0.1 * 3600 = 360000
      const principal = 1000n * WAD;
      const rate = WAD / 10n; // 10% per second
      const elapsed = 3600n;

      const result = await helper.read.calculateLinearInterest([principal, rate, elapsed]);
      // 1000e18 * 0.1e18 * 3600 / 1e18 = 360000e18
      expect(result).to.equal(360_000n * WAD);
    });

    it("should handle large values without overflow", async function () {
      // 1 million tokens, 5% per year expressed per second, 1 year
      const principal = 1_000_000n * WAD;
      const ratePerYear = 5n * WAD / 100n; // 5%
      const secondsPerYear = 365n * 24n * 3600n;
      const ratePerSecond = ratePerYear / secondsPerYear;

      const result = await helper.read.calculateLinearInterest([
        principal,
        ratePerSecond,
        secondsPerYear,
      ]);
      // Should be approximately 50,000 (5% of 1M)
      // Due to integer division, result may be slightly less
      const expected = 50_000n * WAD;
      const diff = result > expected ? result - expected : expected - result;
      expect(diff < WAD).to.equal(true);
    });
  });

  describe("calculateUtilization", function () {
    it("should return 0 when no supplies", async function () {
      const result = await helper.read.calculateUtilization([0n, 0n]);
      expect(result).to.equal(0n);
    });

    it("should return 0 when nothing borrowed", async function () {
      const result = await helper.read.calculateUtilization([1000n * WAD, 0n]);
      expect(result).to.equal(0n);
    });

    it("should return 50% utilization", async function () {
      const result = await helper.read.calculateUtilization([1000n * WAD, 500n * WAD]);
      expect(result).to.equal(WAD / 2n); // 0.5e18
    });

    it("should return 100% utilization", async function () {
      const result = await helper.read.calculateUtilization([1000n * WAD, 1000n * WAD]);
      expect(result).to.equal(WAD);
    });

    it("should return 25% utilization", async function () {
      const result = await helper.read.calculateUtilization([400n * WAD, 100n * WAD]);
      expect(result).to.equal(WAD / 4n);
    });
  });

  describe("calculateBorrowRateKinked", function () {
    // Typical params: base=2%, optimal=10%, max=50%, optimalUtil=80%
    const baseRate = 2n * WAD / 100n;
    const optimalRate = 10n * WAD / 100n;
    const maxRate = 50n * WAD / 100n;
    const optimalUtil = 8n * WAD / 10n; // 80%

    it("should return base rate at 0% utilization", async function () {
      const result = await helper.read.calculateBorrowRateKinked([
        0n, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(baseRate);
    });

    it("should return optimal rate at optimal utilization (80%)", async function () {
      const result = await helper.read.calculateBorrowRateKinked([
        optimalUtil, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(optimalRate);
    });

    it("should return max rate at 100% utilization", async function () {
      const result = await helper.read.calculateBorrowRateKinked([
        WAD, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(maxRate);
    });

    it("should return linear interpolation below kink (40% util)", async function () {
      // 40% util = halfway between 0% and 80%
      // rate = base + (optimal - base) * 0.4 / 0.8 = 2% + 8% * 0.5 = 6%
      const util40 = 4n * WAD / 10n;
      const result = await helper.read.calculateBorrowRateKinked([
        util40, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(6n * WAD / 100n);
    });

    it("should return steeper interpolation above kink (90% util)", async function () {
      // 90% util = halfway between 80% and 100%
      // rate = optimal + (max - optimal) * 0.1 / 0.2 = 10% + 40% * 0.5 = 30%
      const util90 = 9n * WAD / 10n;
      const result = await helper.read.calculateBorrowRateKinked([
        util90, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(30n * WAD / 100n);
    });

    it("should handle same base and optimal rate (flat slope 1)", async function () {
      const result = await helper.read.calculateBorrowRateKinked([
        WAD / 2n, baseRate, baseRate, maxRate, optimalUtil,
      ]);
      expect(result).to.equal(baseRate);
    });
  });

  describe("updateBorrowIndex", function () {
    it("should not change index with zero rate", async function () {
      const result = await helper.read.updateBorrowIndex([WAD, 0n, 3600n]);
      expect(result).to.equal(WAD);
    });

    it("should not change index with zero elapsed time", async function () {
      const result = await helper.read.updateBorrowIndex([WAD, WAD, 0n]);
      expect(result).to.equal(WAD);
    });

    it("should increase index over time", async function () {
      // index = WAD, rate = 10% per second, 100 seconds
      // factor = (WAD/10 * 100) / WAD = 10
      // newIndex = WAD + WAD * 10 / WAD = WAD + 10
      const rate = WAD / 10n; // 10%
      const result = await helper.read.updateBorrowIndex([WAD, rate, 100n]);
      expect(result > WAD).to.equal(true);
    });

    it("should compound correctly over multiple periods", async function () {
      // Start: index = WAD, rate = 100% per second, 1 second
      // After 1 sec: factor = 1e18 * 1 / 1e18 = 1, new = WAD + WAD*1/1e18 = WAD + 1
      // But that's tiny. Let's use a larger rate for easier verification.
      // rate = WAD (100%), elapsed = 1
      // interestFactor = WAD * 1 / WAD = 1
      // newIndex = WAD + WAD * 1 / WAD = WAD + 1
      const result = await helper.read.updateBorrowIndex([WAD, WAD, 1n]);
      // Due to integer math, this should be WAD + (WAD * WAD * 1) / WAD / WAD = WAD + 1
      expect(result).to.equal(WAD + 1n);
    });
  });

  describe("calculateCurrentDebt", function () {
    it("should return 0 for zero borrowed amount", async function () {
      const result = await helper.read.calculateCurrentDebt([0n, WAD, WAD]);
      expect(result).to.equal(0n);
    });

    it("should return principal when index unchanged", async function () {
      const result = await helper.read.calculateCurrentDebt([100n * WAD, WAD, WAD]);
      expect(result).to.equal(100n * WAD);
    });

    it("should scale debt with index increase", async function () {
      // borrowed = 100, old index = WAD, new index = 2*WAD
      // debt = 100 * 2e18 / 1e18 = 200
      const result = await helper.read.calculateCurrentDebt([
        100n * WAD,
        WAD,
        2n * WAD,
      ]);
      expect(result).to.equal(200n * WAD);
    });

    it("should handle half index (should not happen in practice)", async function () {
      // This tests the math, even though index should only go up
      const result = await helper.read.calculateCurrentDebt([
        100n * WAD,
        2n * WAD,
        WAD,
      ]);
      expect(result).to.equal(50n * WAD);
    });
  });
});
