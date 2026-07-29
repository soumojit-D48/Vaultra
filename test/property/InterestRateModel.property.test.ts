import { expect } from "chai";
import hre from "hardhat";
import fc from "fast-check";

const WAD = 1_000_000_000_000_000_000n;

// Typical params
const BASE_RATE = (2n * WAD) / 100n;
const OPTIMAL_RATE = (10n * WAD) / 100n;
const MAX_RATE = (50n * WAD) / 100n;
const OPTIMAL_UTIL = (8n * WAD) / 10n;

describe("InterestRateModel — Property Tests", function () {
  let model: any;

  async function deployModel() {
    return await hre.viem.deployContract("InterestRateModel", [
      BASE_RATE,
      OPTIMAL_RATE,
      MAX_RATE,
      OPTIMAL_UTIL,
    ]);
  }

  beforeEach(async function () {
    model = await deployModel();
  });

  describe("getBorrowRate", function () {
    it("rate is always between baseRate and maxRate", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: WAD }),
          async (utilization) => {
            const rate = await model.read.getBorrowRate([utilization]);
            expect(rate >= BASE_RATE).to.equal(true);
            expect(rate <= MAX_RATE).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("rate is non-decreasing with utilization (monotonicity)", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: WAD - 1n }),
          async (utilization) => {
            const rate1 = await model.read.getBorrowRate([utilization]);
            const rate2 = await model.read.getBorrowRate([utilization + 1n]);
            expect(rate2 >= rate1).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("slope increases after the kink (above optimal util)", async function () {
      const steps = 10;
      const ratesBelow: bigint[] = [];
      const ratesAbove: bigint[] = [];

      // Collect rates below kink
      for (let i = 0; i < steps; i++) {
        const util = (BigInt(i) * OPTIMAL_UTIL) / BigInt(steps);
        ratesBelow.push(await model.read.getBorrowRate([util]));
      }

      // Collect rates above kink
      for (let i = 1; i <= steps; i++) {
        const util = OPTIMAL_UTIL + ((WAD - OPTIMAL_UTIL) * BigInt(i)) / BigInt(steps);
        ratesAbove.push(await model.read.getBorrowRate([util]));
      }

      // Slope below kink: avg increase per step
      let sumBelow = 0n;
      for (let i = 1; i < ratesBelow.length; i++) {
        sumBelow += ratesBelow[i] - ratesBelow[i - 1];
      }
      const avgStepBelow = sumBelow / BigInt(ratesBelow.length - 1);

      // Slope above kink: avg increase per step
      let sumAbove = 0n;
      for (let i = 1; i < ratesAbove.length; i++) {
        sumAbove += ratesAbove[i] - ratesAbove[i - 1];
      }
      const avgStepAbove = sumAbove / BigInt(ratesAbove.length - 1);

      // Slope above kink should be >= slope below kink (steeper or equal)
      // (unless baseRate == optimalRate or optimalRate == maxRate, which would make slopes 0)
      if (avgStepBelow > 0n) {
        expect(avgStepAbove >= avgStepBelow).to.equal(true);
      }
    });

    it("rate at kink equals optimalRate", async function () {
      const rate = await model.read.getBorrowRate([OPTIMAL_UTIL]);
      expect(rate).to.equal(OPTIMAL_RATE);
    });

    it("rate at 0% equals baseRate", async function () {
      const rate = await model.read.getBorrowRate([0n]);
      expect(rate).to.equal(BASE_RATE);
    });

    it("rate at 100% equals maxRate", async function () {
      const rate = await model.read.getBorrowRate([WAD]);
      expect(rate).to.equal(MAX_RATE);
    });
  });

  describe("getUtilization", function () {
    it("utilization is between 0 and WAD when borrowed <= supplied", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 30n }),
          fc.bigInt({ min: 0n, max: 10n ** 30n }),
          async (supplied, borrowedHalf) => {
            const borrowed = borrowedHalf % (supplied + 1n);
            const util = await model.read.getUtilization([supplied, borrowed]);
            expect(util >= 0n).to.equal(true);
            expect(util <= WAD).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("utilization is 0 when nothing is borrowed", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 30n }),
          async (supplied) => {
            const util = await model.read.getUtilization([supplied, 0n]);
            expect(util).to.equal(0n);
          }
        ),
        { numRuns: 30 }
      );
    });

    it("utilization is WAD when fully utilized", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 30n }),
          async (amount) => {
            const util = await model.read.getUtilization([amount, amount]);
            expect(util).to.equal(WAD);
          }
        ),
        { numRuns: 30 }
      );
    });
  });
});
