import { expect } from "chai";
import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;

// Typical params: base=2%, optimal=10%, max=50%, optimalUtil=80%
const BASE_RATE = (2n * WAD) / 100n;
const OPTIMAL_RATE = (10n * WAD) / 100n;
const MAX_RATE = (50n * WAD) / 100n;
const OPTIMAL_UTIL = (8n * WAD) / 10n;

async function expectRevert(promise: Promise<any>, errorSig: string) {
  try {
    await promise;
    expect.fail("Expected revert but call succeeded");
  } catch (e: any) {
    expect(e.message).to.include(errorSig);
  }
}

describe("InterestRateModel", function () {
  let model: any;
  let walletClients: any[];

  async function deployFixture() {
    walletClients = await hre.viem.getWalletClients();
    model = await hre.viem.deployContract("InterestRateModel", [
      BASE_RATE,
      OPTIMAL_RATE,
      MAX_RATE,
      OPTIMAL_UTIL,
    ]);
  }

  beforeEach(async function () {
    await deployFixture();
  });

  // ─── Constructor ───

  describe("constructor", function () {
    it("should set parameters correctly", async function () {
      expect(await model.read.baseRate()).to.equal(BASE_RATE);
      expect(await model.read.optimalRate()).to.equal(OPTIMAL_RATE);
      expect(await model.read.maxRate()).to.equal(MAX_RATE);
      expect(await model.read.optimalUtilization()).to.equal(OPTIMAL_UTIL);
    });

    it("should set deployer as owner", async function () {
      const owner = await model.read.owner();
      expect(owner.toLowerCase()).to.equal(walletClients[0].account.address.toLowerCase());
    });

    it("should revert if optimalUtilization is 0", async function () {
      await expectRevert(
        hre.viem.deployContract("InterestRateModel", [
          BASE_RATE,
          OPTIMAL_RATE,
          MAX_RATE,
          0n,
        ]),
        "InvalidParameters"
      );
    });

    it("should revert if optimalUtilization exceeds WAD", async function () {
      await expectRevert(
        hre.viem.deployContract("InterestRateModel", [
          BASE_RATE,
          OPTIMAL_RATE,
          MAX_RATE,
          WAD + 1n,
        ]),
        "InvalidParameters"
      );
    });

    it("should revert if baseRate > optimalRate", async function () {
      await expectRevert(
        hre.viem.deployContract("InterestRateModel", [
          OPTIMAL_RATE,
          BASE_RATE,
          MAX_RATE,
          OPTIMAL_UTIL,
        ]),
        "InvalidParameters"
      );
    });

    it("should revert if optimalRate > maxRate", async function () {
      await expectRevert(
        hre.viem.deployContract("InterestRateModel", [
          BASE_RATE,
          MAX_RATE,
          OPTIMAL_RATE,
          OPTIMAL_UTIL,
        ]),
        "InvalidParameters"
      );
    });

    it("should allow equal baseRate and optimalRate (flat slope 1)", async function () {
      const m = await hre.viem.deployContract("InterestRateModel", [
        BASE_RATE,
        BASE_RATE,
        MAX_RATE,
        OPTIMAL_UTIL,
      ]);
      expect(await m.read.baseRate()).to.equal(BASE_RATE);
      expect(await m.read.optimalRate()).to.equal(BASE_RATE);
    });

    it("should allow optimalUtilization at exactly WAD (100%)", async function () {
      const m = await hre.viem.deployContract("InterestRateModel", [
        BASE_RATE,
        OPTIMAL_RATE,
        MAX_RATE,
        WAD,
      ]);
      expect(await m.read.optimalUtilization()).to.equal(WAD);
    });
  });

  // ─── getBorrowRate ───

  describe("getBorrowRate", function () {
    it("should return base rate at 0% utilization", async function () {
      const rate = await model.read.getBorrowRate([0n]);
      expect(rate).to.equal(BASE_RATE);
    });

    it("should return optimal rate at kink (80%)", async function () {
      const rate = await model.read.getBorrowRate([OPTIMAL_UTIL]);
      expect(rate).to.equal(OPTIMAL_RATE);
    });

    it("should return max rate at 100% utilization", async function () {
      const rate = await model.read.getBorrowRate([WAD]);
      expect(rate).to.equal(MAX_RATE);
    });

    it("should return linear interpolation below kink (40% util)", async function () {
      // 40% = halfway between 0% and 80%
      // rate = 2% + (10% - 2%) * 0.4 / 0.8 = 2% + 4% = 6%
      const util40 = (4n * WAD) / 10n;
      const rate = await model.read.getBorrowRate([util40]);
      expect(rate).to.equal((6n * WAD) / 100n);
    });

    it("should return steeper interpolation above kink (90% util)", async function () {
      // 90% = halfway between 80% and 100%
      // rate = 10% + (50% - 10%) * 0.1 / 0.2 = 10% + 20% = 30%
      const util90 = (9n * WAD) / 10n;
      const rate = await model.read.getBorrowRate([util90]);
      expect(rate).to.equal((30n * WAD) / 100n);
    });

    it("should be non-decreasing across full utilization range", async function () {
      let prevRate = 0n;
      const steps = 20;
      for (let i = 0; i <= steps; i++) {
        const util = (BigInt(i) * WAD) / BigInt(steps);
        const rate = await model.read.getBorrowRate([util]);
        expect(rate >= prevRate).to.equal(true);
        prevRate = rate;
      }
    });
  });

  // ─── getSupplyRate ───

  describe("getSupplyRate", function () {
    it("should return 0 for any utilization", async function () {
      expect(await model.read.getSupplyRate([0n])).to.equal(0n);
      expect(await model.read.getSupplyRate([WAD / 2n])).to.equal(0n);
      expect(await model.read.getSupplyRate([WAD])).to.equal(0n);
    });
  });

  // ─── getUtilization ───

  describe("getUtilization", function () {
    it("should return 0 when no supplies", async function () {
      expect(await model.read.getUtilization([0n, 0n])).to.equal(0n);
    });

    it("should return 0 when nothing borrowed", async function () {
      expect(await model.read.getUtilization([1000n * WAD, 0n])).to.equal(0n);
    });

    it("should return 50% utilization", async function () {
      expect(await model.read.getUtilization([1000n * WAD, 500n * WAD])).to.equal(WAD / 2n);
    });

    it("should return 100% utilization", async function () {
      expect(await model.read.getUtilization([1000n * WAD, 1000n * WAD])).to.equal(WAD);
    });

    it("should return 25% utilization", async function () {
      expect(await model.read.getUtilization([400n * WAD, 100n * WAD])).to.equal(WAD / 4n);
    });
  });

  // ─── Ownership ───

  describe("ownership", function () {
    it("should transfer ownership", async function () {
      const newOwner = walletClients[1].account.address;
      await model.write.transferOwnership([newOwner]);
      expect((await model.read.owner()).toLowerCase()).to.equal(newOwner.toLowerCase());
    });

    it("should revert transfer to zero address", async function () {
      await expectRevert(
        model.write.transferOwnership([
          "0x0000000000000000000000000000000000000000",
        ]),
        "OwnableUnauthorizedAccount"
      );
    });

    it("should revert transfer from non-owner", async function () {
      const newOwner = walletClients[1].account.address;
      await expectRevert(
        model.write.transferOwnership([newOwner], {
          account: walletClients[1].account,
        }),
        "OwnableUnauthorizedAccount"
      );
    });
  });
});
