const SECONDS_PER_YEAR = 365.25 * 24 * 60 * 60;
const WAD = 1_000_000_000_000_000_000n;

export function formatUnits(value: bigint, decimals: number): string {
  const divisor = 10n ** BigInt(decimals);
  const integer = value / divisor;
  const fraction = value % divisor;
  const fractionStr = fraction.toString().padStart(decimals, "0");
  return `${integer}.${fractionStr}`;
}

export function formatUSD(value: bigint): string {
  const usd = Number(value) / 1e18;
  return usd.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatToken(value: bigint, decimals: number): string {
  const formatted = formatUnits(value, decimals);
  const num = parseFloat(formatted);
  return num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
}

export function formatPercent(ratePerSecond: bigint): string {
  const apy = (Number(ratePerSecond) * SECONDS_PER_YEAR) / 1e18;
  return (apy * 100).toFixed(2) + "%";
}

export function formatWadPercent(wad: bigint): string {
  return (Number(wad) / 1e18 * 100).toFixed(1) + "%";
}

export function shortenAddress(address: string): string {
  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function healthFactorLabel(hf: bigint): {
  label: string;
  color: string;
} {
  const hfNum = Number(hf) / 1e18;
  if (hfNum >= 1.5) return { label: "Healthy", color: "text-emerald-400" };
  if (hfNum >= 1.0) return { label: "At Risk", color: "text-yellow-400" };
  return { label: "Liquidatable", color: "text-red-400" };
}

export function healthFactorValue(hf: bigint): string {
  if (hf >= 2n ** 64n) return "∞";
  return (Number(hf) / 1e18).toFixed(4);
}
