import { expect } from "chai";
import hre from "hardhat";
import fc from "fast-check";
import { LendingPoolHandler } from "./LendingPoolHandler";

const WAD = 1_000_000_000_000_000_000n;

describe("LendingPool — Solvency Invariant Tests", function () {
  this.timeout(300_000);

  async function runInvariantCampaign(numActions: number, numRuns: number) {
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            actorIndex: fc.integer({ min: 0, max: 2 }),
            action: fc.constantFrom("deposit", "borrow", "repay", "withdraw") as fc.Arbitrary<"deposit" | "borrow" | "repay" | "withdraw">,
            amount: fc.bigInt({ min: 100n * WAD, max: 50_000n * WAD }),
          }),
          { minLength: 1, maxLength: numActions }
        ),
        async (actions) => {
          const handler = await LendingPoolHandler.deploy(3);

          for (const { actorIndex, action, amount } of actions) {
            switch (action) {
              case "deposit":
                await handler.deposit(actorIndex, amount);
                break;
              case "borrow":
                await handler.borrow(actorIndex, amount);
                break;
              case "repay":
                await handler.repay(actorIndex, amount);
                break;
              case "withdraw":
                await handler.withdraw(actorIndex, amount);
                break;
            }
          }

          const snap = await handler.snapshot();
          const collAddr = handler.collateralAsset;
          const debtAddr = handler.debtAsset;

          // Invariant 1: Protocol Solvency — totalSupplied >= totalBorrowed
          for (const [asset, totalSupplied] of snap.totalSuppliedPerMarket) {
            const totalBorrowed = snap.totalBorrowedPerMarket.get(asset)!;
            expect(
              totalSupplied >= totalBorrowed,
              `Solvency violated: totalSupplied(${totalSupplied}) < totalBorrowed(${totalBorrowed})`
            ).to.equal(true);
          }

          // Invariant 2: Pool token balances are non-negative (guaranteed by Solidity)
          for (const [, poolBalance] of snap.poolTokenBalances) {
            expect(poolBalance >= 0n).to.equal(true);
          }

          // Invariant 3: Sum of user deposits <= totalSupplied per market
          for (const asset of [collAddr, debtAddr]) {
            let sumDeposits = 0n;
            for (const [, deposits] of snap.userDeposits) {
              sumDeposits += deposits.get(asset) ?? 0n;
            }
            const totalSupplied = snap.totalSuppliedPerMarket.get(asset)!;
            expect(
              sumDeposits <= totalSupplied,
              `Sum of deposits(${sumDeposits}) > totalSupplied(${totalSupplied})`
            ).to.equal(true);
          }

          // Invariant 4: Borrow index monotonicity — index >= WAD
          for (const [, index] of snap.borrowIndex) {
            expect(index >= WAD, `Borrow index(${index}) < WAD`).to.equal(true);
          }

          // Invariant 5: Health factor consistency — active borrowers have HF >= 1
          for (const actor of handler.actors) {
            const [hf, , borrowValue] = await handler.pool.read.getHealthFactor([actor.address]);
            if (borrowValue > 0n) {
              expect(
                hf >= WAD,
                `HF(${hf}) < 1 for actor ${actor.address} with borrows`
              ).to.equal(true);
            }
          }
        }
      ),
      { numRuns }
    );
  }

  describe("Protocol solvency across randomized sequences", function () {
    it("holds for 3-action sequences (20 runs)", async function () {
      await runInvariantCampaign(3, 20);
    });

    it("holds for 5-action sequences (15 runs)", async function () {
      await runInvariantCampaign(5, 15);
    });

    it("holds for 8-action sequences (10 runs)", async function () {
      await runInvariantCampaign(8, 10);
    });
  });

  describe("Deposit-only invariants", function () {
    it("sum of user deposits <= totalSupplied when no borrows occur", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.array(
            fc.record({
              actorIndex: fc.integer({ min: 0, max: 2 }),
              amount: fc.bigInt({ min: 100n * WAD, max: 20_000n * WAD }),
            }),
            { minLength: 1, maxLength: 6 }
          ),
          async (deposits) => {
            const handler = await LendingPoolHandler.deploy(3);

            for (const { actorIndex, amount } of deposits) {
              await handler.deposit(actorIndex, amount);
            }

            const snap = await handler.snapshot();
            const collAddr = handler.collateralAsset;
            const debtAddr = handler.debtAsset;

            for (const asset of [collAddr, debtAddr]) {
              let sumDeposits = 0n;
              for (const [, d] of snap.userDeposits) {
                sumDeposits += d.get(asset) ?? 0n;
              }
              const totalSupplied = snap.totalSuppliedPerMarket.get(asset)!;
              expect(sumDeposits <= totalSupplied).to.equal(true);
            }
          }
        ),
        { numRuns: 10 }
      );
    });
  });

  describe("Borrow-repay roundtrip", function () {
    it("full repayment returns position to zero", async function () {
      await fc.assert(
        fc.asyncProperty(
          fc.bigInt({ min: 1000n * WAD, max: 10_000n * WAD }),
          fc.bigInt({ min: 100n * WAD, max: 5000n * WAD }),
          async (depositAmt, borrowAmt) => {
            if (borrowAmt > (depositAmt * 75n) / 100n) return;

            const handler = await LendingPoolHandler.deploy(2);
            const actor = handler.actors[0];

            await handler.deposit(0, depositAmt);
            await handler.borrow(0, borrowAmt);
            await handler.repay(0, borrowAmt + 1000n * WAD);
            await handler.withdraw(0, depositAmt);

            const snap = await handler.snapshot();
            const pos = snap.userDeposits.get(actor.address)!;
            const debt = snap.userBorrows.get(actor.address)!;

            expect(pos.get(handler.collateralAsset) ?? 0n).to.equal(0n);
            expect(debt.get(handler.debtAsset) ?? 0n).to.equal(0n);
          }
        ),
        { numRuns: 5 }
      );
    });
  });

  describe("Price impact on solvency", function () {
    it("solvency holds after price drops", async function () {
      const handler = await LendingPoolHandler.deploy(2);

      await handler.deposit(0, 10_000n * WAD);
      await handler.borrow(0, 5000n * WAD);

      // Drop collateral price by 50%
      await handler.collateralFeed.write.updateAnswer([1000_00000000n]);

      const snap = await handler.snapshot();
      const collSupplied = snap.totalSuppliedPerMarket.get(handler.collateralAsset)!;
      const collBorrowed = snap.totalBorrowedPerMarket.get(handler.collateralAsset)!;
      expect(collSupplied >= collBorrowed).to.equal(true);

      const debtSupplied = snap.totalSuppliedPerMarket.get(handler.debtAsset)!;
      const debtBorrowed = snap.totalBorrowedPerMarket.get(handler.debtAsset)!;
      expect(debtSupplied >= debtBorrowed).to.equal(true);
    });
  });
});
