import { expect } from "chai";
import hre from "hardhat";
import fc from "fast-check";

const WAD = 1_000_000_000_000_000_000n;
const MAX_UINT256 = 2n ** 256n - 1n;
const MAX_GEN = 10n ** 30n;

describe("HealthFactorLib — Property Tests", function () {
  let helper: Awaited<ReturnType<typeof deployHelper>>;

  async function deployHelper() {
    return await hre.viem.deployContract("LibraryTestHelper");
  }

  beforeEach(async function () {
    helper = await deployHelper();
  });

  describe("calculateHealthFactor", function () {
    it("HF >= 1 when collateral * threshold >= borrow", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, borrow, thresholdPct) => {
            const threshold = (BigInt(thresholdPct) * WAD) / 100n;
            const [hf, isHealthy] = await helper.read.calculateHealthFactor([
              collateral,
              borrow,
              threshold,
            ]);
            const expectedHealthy = collateral * threshold >= borrow * WAD;
            expect(isHealthy).to.equal(expectedHealthy);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("HF is always 0 when collateral is 0", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (borrow, thresholdPct) => {
            const threshold = (BigInt(thresholdPct) * WAD) / 100n;
            const [hf] = await helper.read.calculateHealthFactor([0n, borrow, threshold]);
            expect(hf).to.equal(0n);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("HF is always MAX_UINT256 when borrow is 0", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, thresholdPct) => {
            const threshold = (BigInt(thresholdPct) * WAD) / 100n;
            const [hf] = await helper.read.calculateHealthFactor([
              collateral,
              0n,
              threshold,
            ]);
            expect(hf).to.equal(MAX_UINT256);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("isHealthy is false when HF < 1", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, borrow, thresholdPct) => {
            const threshold = (BigInt(thresholdPct) * WAD) / 100n;
            const [, isHealthy] = await helper.read.calculateHealthFactor([
              collateral,
              borrow,
              threshold,
            ]);
            const hf = (collateral * threshold) / borrow;
            expect(isHealthy).to.equal(hf >= WAD);
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe("calculateMaxBorrow", function () {
    it("maxBorrow <= collateral when factor <= 1", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, factorPct) => {
            const factor = (BigInt(factorPct) * WAD) / 100n;
            const maxBorrow = await helper.read.calculateMaxBorrow([collateral, factor]);
            expect(maxBorrow <= collateral).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("maxBorrow is proportional to collateral (within truncation tolerance)", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: MAX_GEN / 2n }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, factorPct) => {
            const factor = (BigInt(factorPct) * WAD) / 100n;
            const maxBorrow1 = await helper.read.calculateMaxBorrow([collateral, factor]);
            const maxBorrow2 = await helper.read.calculateMaxBorrow([collateral * 2n, factor]);
            const diff = maxBorrow2 > maxBorrow1 * 2n ? maxBorrow2 - maxBorrow1 * 2n : maxBorrow1 * 2n - maxBorrow2;
            expect(diff <= 2n).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });
  });

  describe("isLiquidatable", function () {
    it("consistent with HF < WAD", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.integer({ min: 1, max: 100 }),
          async (collateral, borrow, thresholdPct) => {
            const threshold = (BigInt(thresholdPct) * WAD) / 100n;
            const [hf] = await helper.read.calculateHealthFactor([
              collateral,
              borrow,
              threshold,
            ]);
            const liquidatable = await helper.read.isLiquidatable([hf]);
            expect(liquidatable).to.equal(hf < WAD);
          }
        ),
        { numRuns: 50 }
      );
    });
  });
});
