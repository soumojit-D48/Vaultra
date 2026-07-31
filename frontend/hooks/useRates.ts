"use client";

import { useReadContract, useWatchBlockNumber } from "wagmi";
import { contractConfig } from "@/lib/contracts";

export function useBorrowRate(asset: `0x${string}` | undefined) {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getBorrowRate",
    args: asset ? [asset] : undefined,
    query: { enabled: !!asset },
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  return {
    borrowRate: (data as bigint | undefined) ?? 0n,
    isLoading,
  };
}

export function useSupplyRate(asset: `0x${string}` | undefined) {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getSupplyRate",
    args: asset ? [asset] : undefined,
    query: { enabled: !!asset },
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  return {
    supplyRate: (data as bigint | undefined) ?? 0n,
    isLoading,
  };
}
