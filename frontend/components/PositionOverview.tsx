"use client";

import { useHealthFactor } from "@/hooks/useHealthFactor";
import {
  formatUSD,
  healthFactorValue,
  healthFactorLabel,
} from "@/lib/formatters";

interface PositionOverviewProps {
  userAddress: `0x${string}`;
}

export function PositionOverview({ userAddress }: PositionOverviewProps) {
  const {
    healthFactor,
    collateralValueUsd,
    borrowValueUsd,
    isLoading,
  } = useHealthFactor(userAddress);

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 animate-pulse">
        <div className="h-6 w-40 rounded bg-zinc-800" />
        <div className="mt-4 space-y-3">
          <div className="h-4 w-full rounded bg-zinc-800" />
          <div className="h-4 w-3/4 rounded bg-zinc-800" />
        </div>
      </div>
    );
  }

  const hasPosition = collateralValueUsd > 0n || borrowValueUsd > 0n;
  const { label, color } = healthFactorLabel(healthFactor);
  const ltvratio =
    collateralValueUsd > 0n
      ? ((borrowValueUsd * 10000n) / collateralValueUsd)
      : 0n;

  if (!hasPosition) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6">
        <h3 className="text-lg font-semibold text-white">Your Position</h3>
        <p className="mt-3 text-sm text-zinc-400">
          No active position. Deposit collateral to start borrowing.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-semibold text-white">Your Position</h3>
        <div className={`flex items-center gap-2 ${color}`}>
          <div className="h-2 w-2 rounded-full bg-current" />
          <span className="text-sm font-medium">{label}</span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-5">
        <div className="rounded-xl bg-zinc-800/50 p-4">
          <p className="text-xs text-zinc-500">Collateral Value</p>
          <p className="mt-1 text-xl font-semibold text-white">
            {formatUSD(collateralValueUsd)}
          </p>
        </div>
        <div className="rounded-xl bg-zinc-800/50 p-4">
          <p className="text-xs text-zinc-500">Borrow Value</p>
          <p className="mt-1 text-xl font-semibold text-white">
            {formatUSD(borrowValueUsd)}
          </p>
        </div>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-5">
        <div className="rounded-xl bg-zinc-800/50 p-4">
          <p className="text-xs text-zinc-500">Health Factor</p>
          <p className={`mt-1 text-xl font-semibold ${color}`}>
            {healthFactorValue(healthFactor)}
          </p>
        </div>
        <div className="rounded-xl bg-zinc-800/50 p-4">
          <p className="text-xs text-zinc-500">LTV Ratio</p>
          <p className="mt-1 text-xl font-semibold text-white">
            {(Number(ltvratio) / 100).toFixed(1)}%
          </p>
        </div>
      </div>
    </div>
  );
}
