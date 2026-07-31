"use client";

import { useReadContract, useWatchBlockNumber } from "wagmi";
import { contractConfig } from "@/lib/contracts";

export interface HealthFactorData {
  healthFactor: bigint;
  collateralValueUsd: bigint;
  borrowValueUsd: bigint;
}

export function useHealthFactor(userAddress: `0x${string}` | undefined) {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getHealthFactor",
    args: userAddress ? [userAddress] : undefined,
    query: { enabled: !!userAddress },
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  const result = data as HealthFactorData | undefined;

  return {
    healthFactor: result?.healthFactor ?? 0n,
    collateralValueUsd: result?.collateralValueUsd ?? 0n,
    borrowValueUsd: result?.borrowValueUsd ?? 0n,
    isLoading,
  };
}
