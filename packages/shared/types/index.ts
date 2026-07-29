export interface Market {
  asset: `0x${string}`;
  priceFeed: `0x${string}`;
  collateralFactor: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
  isActive: boolean;
  totalSupplied: bigint;
  totalBorrowed: bigint;
  lastAccrualTimestamp: bigint;
}

export interface Position {
  deposited: bigint;
  borrowed: bigint;
}

export interface HealthFactorResult {
  healthFactor: bigint;
  collateralValueUsd: bigint;
  borrowValueUsd: bigint;
  isHealthy: boolean;
}
