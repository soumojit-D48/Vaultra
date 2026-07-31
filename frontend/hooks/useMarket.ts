"use client";

import { useReadContract, useWatchBlockNumber } from "wagmi";
import { contractConfig } from "@/lib/contracts";

export interface MarketData {
  asset: `0x${string}`;
  priceFeed: `0x${string}`;
  collateralFactor: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
  isActive: boolean;
  totalSupplied: bigint;
  totalBorrowed: bigint;
  lastAccrualTimestamp: bigint;
  borrowIndex: bigint;
}

export function useMarket(asset: `0x${string}` | undefined) {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getMarket",
    args: asset ? [asset] : undefined,
    query: { enabled: !!asset },
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  const market = data as MarketData | undefined;

  const utilization =
    market && market.totalSupplied > 0n
      ? (market.totalBorrowed * 10000n) / market.totalSupplied
      : 0n;

  return {
    market,
    utilization,
    isLoading,
  };
}
