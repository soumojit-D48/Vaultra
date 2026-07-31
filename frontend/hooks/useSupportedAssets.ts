"use client";

import { useReadContract, useWatchBlockNumber } from "wagmi";
import { useState, useEffect } from "react";
import { contractConfig } from "@/lib/contracts";

export function useSupportedAssets() {
  const { data, isLoading, refetch } = useReadContract({
    ...contractConfig.lendingPool,
    functionName: "getSupportedAssets",
  });

  useWatchBlockNumber({
    onBlockNumber: () => refetch(),
    poll: true,
    pollingInterval: 12_000,
  });

  return {
    assets: (data as `0x${string}`[] | undefined) ?? [],
    isLoading,
  };
}
