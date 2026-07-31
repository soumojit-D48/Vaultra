"use client";

import { useReadContract, useWatchBlockNumber, useAccount } from "wagmi";
import { contractConfig } from "@/lib/contracts";

export interface PositionData {
  deposited: bigint;
  borrowedAmount: bigint;
  borrowIndexAtDeposit: bigint;
}

export function useUserPosition(
  asset: `0x${string}` | undefined,
  userAddress: `0x${string}` | undefined
) {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getPosition",
    args: asset && userAddress ? [userAddress, asset] : undefined,
    query: { enabled: !!asset && !!userAddress },
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  const position = data as PositionData | undefined;

  return {
    position,
    isLoading,
  };
}
