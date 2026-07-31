"use client";

import { useAccount } from "wagmi";
import { Header } from "@/components/Header";
import { MarketCard } from "@/components/MarketCard";
import { PositionOverview } from "@/components/PositionOverview";
import { useSupportedAssets } from "@/hooks/useSupportedAssets";

const TOKEN_INFO: Record<string, { symbol: string; decimals: number }> = {
  "0x38a85ba2a8e59d282bb9e89538487ce554059099": {
    symbol: "mWETH",
    decimals: 18,
  },
};

export default function DashboardPage() {
  const { address } = useAccount();
  const { assets, isLoading: assetsLoading } = useSupportedAssets();

  return (
    <div className="min-h-screen bg-zinc-950">
      <Header />
      <main className="mx-auto max-w-5xl px-6 py-10">
        <div className="mb-8">
          <h1 className="text-2xl font-bold text-white">Dashboard</h1>
          <p className="mt-1 text-sm text-zinc-400">
            View protocol markets and your positions on Sepolia.
          </p>
        </div>

        {address && (
          <section className="mb-10">
            <PositionOverview userAddress={address} />
          </section>
        )}

        <section>
          <h2 className="mb-4 text-lg font-semibold text-white">Markets</h2>
          {assetsLoading ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6">
              <div className="h-6 w-32 rounded bg-zinc-800 animate-pulse" />
            </div>
          ) : assets.length === 0 ? (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-6 text-center">
              <p className="text-sm text-zinc-400">No markets available.</p>
            </div>
          ) : (
            <div className="grid gap-6 sm:grid-cols-2">
              {assets.map((asset) => {
                const info = TOKEN_INFO[asset.toLowerCase()] ?? {
                  symbol: "UNKNOWN",
                  decimals: 18,
                };
                return (
                  <MarketCard
                    key={asset}
                    asset={asset}
                    tokenSymbol={info.symbol}
                    tokenDecimals={info.decimals}
                  />
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
