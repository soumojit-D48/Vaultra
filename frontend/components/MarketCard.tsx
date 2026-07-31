"use client";

import {
  formatPercent,
  formatToken,
  formatWadPercent,
} from "@/lib/formatters";
import { useMarket } from "@/hooks/useMarket";
import { useBorrowRate } from "@/hooks/useRates";
import { useAccount } from "wagmi";
import { useUserPosition } from "@/hooks/useUserPosition";

interface MarketCardProps {
  asset: `0x${string}`;
  tokenSymbol: string;
  tokenDecimals: number;
}

export function MarketCard({ asset, tokenSymbol, tokenDecimals }: MarketCardProps) {
  const { address } = useAccount();
  const { market, utilization } = useMarket(asset);
  const { borrowRate } = useBorrowRate(asset);
  const { position } = useUserPosition(asset, address);

  if (!market) {
    return (
      <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 animate-pulse">
        <div className="h-6 w-32 rounded bg-zinc-800" />
        <div className="mt-4 space-y-3">
          <div className="h-4 w-full rounded bg-zinc-800" />
          <div className="h-4 w-3/4 rounded bg-zinc-800" />
        </div>
      </div>
    );
  }

  const totalSuppliedNum = parseFloat(formatToken(market.totalSupplied, tokenDecimals));
  const totalBorrowedNum = parseFloat(formatToken(market.totalBorrowed, tokenDecimals));
  const tvl = totalSuppliedNum - totalBorrowedNum;

  return (
    <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 transition-colors hover:border-zinc-700">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-400 font-bold text-sm">
            {tokenSymbol.slice(0, 2)}
          </div>
          <div>
            <h3 className="text-lg font-semibold text-white">{tokenSymbol}</h3>
            <p className="text-xs text-zinc-500">
              {shortenAddr(asset)}
            </p>
          </div>
        </div>
        {market.isActive ? (
          <span className="rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-400">
            Active
          </span>
        ) : (
          <span className="rounded-full bg-zinc-700/50 px-3 py-1 text-xs font-medium text-zinc-400">
            Inactive
          </span>
        )}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-4">
        <Stat label="Total Supplied" value={`${formatToken(market.totalSupplied, tokenDecimals)} ${tokenSymbol}`} />
        <Stat label="Total Borrowed" value={`${formatToken(market.totalBorrowed, tokenDecimals)} ${tokenSymbol}`} />
        <Stat label="Utilization" value={formatPercent(utilization * (10n ** 16n))} />
        <Stat label="Borrow APY" value={formatPercent(borrowRate)} />
        <Stat label="Collateral Factor" value={formatWadPercent(market.collateralFactor)} />
        <Stat label="Liq. Threshold" value={formatWadPercent(market.liquidationThreshold)} />
      </div>

      {address && position && (position.deposited > 0n || position.borrowedAmount > 0n) && (
        <div className="mt-4 rounded-xl bg-zinc-800/50 p-4">
          <p className="text-xs font-medium text-zinc-400 mb-2">Your Position</p>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <span className="text-zinc-500">Supplied: </span>
              <span className="text-white font-medium">
                {formatToken(position.deposited, tokenDecimals)} {tokenSymbol}
              </span>
            </div>
            <div>
              <span className="text-zinc-500">Borrowed: </span>
              <span className="text-white font-medium">
                {formatToken(position.borrowedAmount, tokenDecimals)} {tokenSymbol}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-zinc-500">{label}</p>
      <p className="text-sm font-medium text-white mt-0.5">{value}</p>
    </div>
  );
}

function shortenAddr(addr: string): string {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}
