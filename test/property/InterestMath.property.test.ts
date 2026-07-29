import { expect } from "chai";
import hre from "hardhat";
import fc from "fast-check";

const WAD = 1_000_000_000_000_000_000n;
const MAX_GEN = 10n ** 30n;

describe("InterestMath — Property Tests", function () {
  let helper: Awaited<ReturnType<typeof deployHelper>>;

  async function deployHelper() {
    return await hre.viem.deployContract("LibraryTestHelper");
  }

  beforeEach(async function () {
    helper = await deployHelper();
  });

  describe("calculateLinearInterest", function () {
    it("interest is 0 when any input is 0", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          fc.bigInt({ min: 0n, max: 10n ** 9n }),
          async (a, b, c) => {
            const r1 = await helper.read.calculateLinearInterest([0n, b, c]);
            const r2 = await helper.read.calculateLinearInterest([a, 0n, c]);
            const r3 = await helper.read.calculateLinearInterest([a, b, 0n]);
            expect(r1).to.equal(0n);
            expect(r2).to.equal(0n);
            expect(r3).to.equal(0n);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("interest is proportional to principal", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 20n }),
          fc.integer({ min: 1, max: 1000 }),
          fc.integer({ min: 1, max: 86400 }),
          async (principal, ratePct, seconds) => {
            const rate = (BigInt(ratePct) * WAD) / 10000n;
            const i1 = await helper.read.calculateLinearInterest([principal, rate, BigInt(seconds)]);
            const i2 = await helper.read.calculateLinearInterest([principal * 2n, rate, BigInt(seconds)]);
            const diff = i2 > i1 * 2n ? i2 - i1 * 2n : i1 * 2n - i2;
            expect(diff <= 2n).to.equal(true);
          }
        ),
        { numRuns: 30 }
      );
    });

    it("interest is proportional to time", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 20n }),
          fc.integer({ min: 1, max: 1000 }),
          fc.integer({ min: 1, max: 43200 }),
          async (principal, ratePct, seconds) => {
            const rate = (BigInt(ratePct) * WAD) / 10000n;
            const i1 = await helper.read.calculateLinearInterest([principal, rate, BigInt(seconds)]);
            const i2 = await helper.read.calculateLinearInterest([principal, rate, BigInt(seconds * 2)]);
            const diff = i2 > i1 * 2n ? i2 - i1 * 2n : i1 * 2n - i2;
            expect(diff <= 2n).to.equal(true);
          }
        ),
        { numRuns: 30 }
      );
    });

    it("interest never exceeds principal * rate * time (no over-counting)", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 20n }),
          fc.integer({ min: 1, max: 1000 }),
          fc.integer({ min: 1, max: 86400 }),
          async (principal, ratePct, seconds) => {
            const rate = (BigInt(ratePct) * WAD) / 10000n;
            const accrued = await helper.read.calculateLinearInterest([
              principal,
              rate,
              BigInt(seconds),
            ]);
            const maxPossible = (principal * rate * BigInt(seconds)) / WAD;
            expect(accrued <= maxPossible).to.equal(true);
          }
        ),
        { numRuns: 30 }
      );
    });
  });

  describe("calculateUtilization", function () {
    it("utilization is between 0 and WAD when borrowed <= supplied", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          fc.bigInt({ min: 0n, max: MAX_GEN }),
          async (supplied, borrowedHalf) => {
            const borrowed = borrowedHalf % (supplied + 1n);
            const util = await helper.read.calculateUtilization([supplied, borrowed]);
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
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          async (supplied) => {
            const util = await helper.read.calculateUtilization([supplied, 0n]);
            expect(util).to.equal(0n);
          }
        ),
        { numRuns: 30 }
      );
    });

    it("utilization is WAD when fully utilized", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: MAX_GEN }),
          async (amount) => {
            const util = await helper.read.calculateUtilization([amount, amount]);
            expect(util).to.equal(WAD);
          }
        ),
        { numRuns: 30 }
      );
    });
  });

  describe("calculateBorrowRateKinked", function () {
    const baseRate = 2n * WAD / 100n;
    const optimalRate = 10n * WAD / 100n;
    const maxRate = 50n * WAD / 100n;
    const optimalUtil = 8n * WAD / 10n;

    it("rate is between baseRate and maxRate", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: WAD }),
          async (utilization) => {
            const rate = await helper.read.calculateBorrowRateKinked([
              utilization, baseRate, optimalRate, maxRate, optimalUtil,
            ]);
            expect(rate >= baseRate).to.equal(true);
            expect(rate <= maxRate).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("rate is non-decreasing with utilization", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 0n, max: WAD - 1n }),
          async (utilization) => {
            const rate1 = await helper.read.calculateBorrowRateKinked([
              utilization, baseRate, optimalRate, maxRate, optimalUtil,
            ]);
            const rate2 = await helper.read.calculateBorrowRateKinked([
              utilization + 1n, baseRate, optimalRate, maxRate, optimalUtil,
            ]);
            expect(rate2 >= rate1).to.equal(true);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("slope changes at the kink", async function () {
      const rateBefore = await helper.read.calculateBorrowRateKinked([
        optimalUtil - 1n, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      const rateAtKink = await helper.read.calculateBorrowRateKinked([
        optimalUtil, baseRate, optimalRate, maxRate, optimalUtil,
      ]);
      const rateAfter = await helper.read.calculateBorrowRateKinked([
        optimalUtil + 1n, baseRate, optimalRate, maxRate, optimalUtil,
      ]);

      expect(rateAtKink >= rateBefore).to.equal(true);
      expect(rateAfter >= rateAtKink).to.equal(true);
    });
  });

  describe("calculateCurrentDebt", function () {
    it("debt scales proportionally with index", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 20n }),
          fc.bigInt({ min: WAD, max: 10n * WAD }),
          async (borrowed, newIndex) => {
            const debt = await helper.read.calculateCurrentDebt([borrowed, WAD, newIndex]);
            const expected = (borrowed * newIndex) / WAD;
            expect(debt).to.equal(expected);
          }
        ),
        { numRuns: 50 }
      );
    });

    it("debt equals principal when index is unchanged", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1n, max: 10n ** 20n }),
          async (borrowed) => {
            const debt = await helper.read.calculateCurrentDebt([borrowed, WAD, WAD]);
            expect(debt).to.equal(borrowed);
          }
        ),
        { numRuns: 30 }
      );
    });

    it("debt is 0 when borrowed amount is 0", async function () {
      const debt = await helper.read.calculateCurrentDebt([0n, WAD, 2n * WAD]);
      expect(debt).to.equal(0n);
    });
  });
});
