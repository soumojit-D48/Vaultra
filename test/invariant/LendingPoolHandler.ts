import hre from "hardhat";

const WAD = 1_000_000_000_000_000_000n;
const DEFAULT_PRICE = 2000_00000000n;
const COLLATERAL_FACTOR = 75n * WAD / 100n;
const LIQUIDATION_THRESHOLD = 80n * WAD / 100n;
const LIQUIDATION_BONUS = 5n * WAD / 100n;

export interface Actor {
  address: string;
  walletClient: any;
}

export interface InvariantSnapshot {
  totalSuppliedPerMarket: Map<string, bigint>;
  totalBorrowedPerMarket: Map<string, bigint>;
  userDeposits: Map<string, Map<string, bigint>>;
  userBorrows: Map<string, Map<string, bigint>>;
  tokenBalances: Map<string, Map<string, bigint>>;
  poolTokenBalances: Map<string, bigint>;
  borrowIndex: Map<string, bigint>;
}

export class LendingPoolHandler {
  pool: any;
  oracle: any;
  rateModel: any;
  collateralToken: any;
  debtToken: any;
  collateralFeed: any;
  debtFeed: any;
  owner: Actor;
  actors: Actor[];

  private constructor(
    pool: any,
    oracle: any,
    rateModel: any,
    collateralToken: any,
    debtToken: any,
    collateralFeed: any,
    debtFeed: any,
    owner: Actor,
    actors: Actor[],
  ) {
    this.pool = pool;
    this.oracle = oracle;
    this.rateModel = rateModel;
    this.collateralToken = collateralToken;
    this.debtToken = debtToken;
    this.collateralFeed = collateralFeed;
    this.debtFeed = debtFeed;
    this.owner = owner;
    this.actors = actors;
  }

  get collateralAsset(): string {
    return this.collateralToken.address;
  }

  get debtAsset(): string {
    return this.debtToken.address;
  }

  static async deploy(numActors: number = 3): Promise<LendingPoolHandler> {
    const walletClients = await hre.viem.getWalletClients();
    const owner: Actor = {
      address: walletClients[0].account.address,
      walletClient: walletClients[0],
    };

    const actors: Actor[] = [];
    for (let i = 0; i < numActors && i < walletClients.length; i++) {
      actors.push({
        address: walletClients[i].account.address,
        walletClient: walletClients[i],
      });
    }

    const collateralToken = await hre.viem.deployContract("MockERC20", ["Collateral", "COL", 18]);
    const debtToken = await hre.viem.deployContract("MockERC20", ["Debt", "DBT", 18]);
    const collateralFeed = await hre.viem.deployContract("MockV3Aggregator", [8, DEFAULT_PRICE]);
    const debtFeed = await hre.viem.deployContract("MockV3Aggregator", [8, DEFAULT_PRICE]);

    const oracle = await hre.viem.deployContract("PriceOracle");
    await oracle.write.setAssetFeed([collateralToken.address, collateralFeed.address, 0n]);
    await oracle.write.setAssetFeed([debtToken.address, debtFeed.address, 0n]);

    const rateModel = await hre.viem.deployContract("InterestRateModel", [
      (2n * WAD) / 100n,
      (10n * WAD) / 100n,
      (50n * WAD) / 100n,
      (8n * WAD) / 10n,
    ]);

    const pool = await hre.viem.deployContract("LendingPool", [
      owner.address, rateModel.address, oracle.address,
    ]);

    await pool.write.addMarket([
      collateralToken.address, collateralFeed.address,
      COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
    ]);
    await pool.write.addMarket([
      debtToken.address, debtFeed.address,
      COLLATERAL_FACTOR, LIQUIDATION_THRESHOLD, LIQUIDATION_BONUS,
    ]);

    const seedAmount = 1_000_000n * WAD;
    await debtToken.write.mint([owner.address, seedAmount]);
    await debtToken.write.approve([pool.address, seedAmount], { account: owner.walletClient.account });
    await pool.write.deposit([debtToken.address, seedAmount], { account: owner.walletClient.account });

    const actorFundAmount = 100_000n * WAD;
    for (const actor of actors) {
      await collateralToken.write.mint([actor.address, actorFundAmount]);
      await debtToken.write.mint([actor.address, actorFundAmount]);
    }

    return new LendingPoolHandler(
      pool, oracle, rateModel, collateralToken, debtToken, collateralFeed, debtFeed, owner, actors,
    );
  }

  async deposit(actorIndex: number, amount: bigint): Promise<boolean> {
    const actor = this.actors[actorIndex % this.actors.length];
    if (!actor) return false;
    const bounded = this.boundAmount(amount);
    if (bounded === 0n) return false;

    try {
      await this.collateralToken.write.approve([this.pool.address, bounded], { account: actor.walletClient.account });
      await this.pool.write.deposit([this.collateralToken.address, bounded], { account: actor.walletClient.account });
      return true;
    } catch {
      return false;
    }
  }

  async borrow(actorIndex: number, amount: bigint): Promise<boolean> {
    const actor = this.actors[actorIndex % this.actors.length];
    if (!actor) return false;
    const bounded = this.boundAmount(amount);
    if (bounded === 0n) return false;

    try {
      await this.pool.write.borrow([this.debtToken.address, bounded], { account: actor.walletClient.account });
      return true;
    } catch {
      return false;
    }
  }

  async repay(actorIndex: number, amount: bigint): Promise<boolean> {
    const actor = this.actors[actorIndex % this.actors.length];
    if (!actor) return false;
    const bounded = this.boundAmount(amount);
    if (bounded === 0n) return false;

    try {
      await this.debtToken.write.approve([this.pool.address, bounded], { account: actor.walletClient.account });
      await this.pool.write.repay([this.debtToken.address, bounded], { account: actor.walletClient.account });
      return true;
    } catch {
      return false;
    }
  }

  async withdraw(actorIndex: number, amount: bigint): Promise<boolean> {
    const actor = this.actors[actorIndex % this.actors.length];
    if (!actor) return false;
    const bounded = this.boundAmount(amount);
    if (bounded === 0n) return false;

    try {
      await this.pool.write.withdraw([this.collateralToken.address, bounded], { account: actor.walletClient.account });
      return true;
    } catch {
      return false;
    }
  }

  async snapshot(): Promise<InvariantSnapshot> {
    const totalSuppliedPerMarket = new Map<string, bigint>();
    const totalBorrowedPerMarket = new Map<string, bigint>();
    const userDeposits = new Map<string, Map<string, bigint>>();
    const userBorrows = new Map<string, Map<string, bigint>>();
    const tokenBalances = new Map<string, Map<string, bigint>>();
    const poolTokenBalances = new Map<string, bigint>();
    const borrowIndex = new Map<string, bigint>();

    const assets = [this.collateralToken.address, this.debtToken.address];

    for (const asset of assets) {
      const market = await this.pool.read.getMarket([asset]);
      totalSuppliedPerMarket.set(asset, market.totalSupplied);
      totalBorrowedPerMarket.set(asset, market.totalBorrowed);
      borrowIndex.set(asset, market.borrowIndex);

      const tokenContract = asset === this.collateralToken.address ? this.collateralToken : this.debtToken;
      const poolBal = await tokenContract.read.balanceOf([this.pool.address]);
      poolTokenBalances.set(asset, poolBal);
    }

    for (const actor of this.actors) {
      const deposits = new Map<string, bigint>();
      const borrows = new Map<string, bigint>();

      for (const asset of assets) {
        const pos = await this.pool.read.getPosition([actor.address, asset]);
        deposits.set(asset, pos.deposited);
        borrows.set(asset, pos.borrowedAmount);

        const tokenContract = asset === this.collateralToken.address ? this.collateralToken : this.debtToken;
        const bal = await tokenContract.read.balanceOf([actor.address]);
        if (!tokenBalances.has(actor.address)) {
          tokenBalances.set(actor.address, new Map());
        }
        tokenBalances.get(actor.address)!.set(asset, bal);
      }

      userDeposits.set(actor.address, deposits);
      userBorrows.set(actor.address, borrows);
    }

    return {
      totalSuppliedPerMarket,
      totalBorrowedPerMarket,
      userDeposits,
      userBorrows,
      tokenBalances,
      poolTokenBalances,
      borrowIndex,
    };
  }

  private boundAmount(amount: bigint): bigint {
    const max = 50_000n * WAD;
    const min = 100n * WAD;
    if (amount < min) return min;
    if (amount > max) return max;
    return amount;
  }
}
