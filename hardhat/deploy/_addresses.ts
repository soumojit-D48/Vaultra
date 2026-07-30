import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

const PATH = resolve(__dirname, "..", "deployed-addresses.json");

export interface DeployedAddresses {
  priceOracle: string;
  interestRateModel: string;
  lendingPool: string;
  mockToken: string;
  mockPriceFeed: string;
}

const DEFAULTS: DeployedAddresses = {
  priceOracle: "",
  interestRateModel: "",
  lendingPool: "",
  mockToken: "",
  mockPriceFeed: "",
};

export function loadAddresses(): DeployedAddresses {
  if (!existsSync(PATH)) return { ...DEFAULTS };
  const raw = readFileSync(PATH, "utf-8");
  return { ...DEFAULTS, ...JSON.parse(raw) };
}

export function saveAddresses(patch: Partial<DeployedAddresses>): DeployedAddresses {
  const current = loadAddresses();
  const merged = { ...current, ...patch };
  writeFileSync(PATH, JSON.stringify(merged, null, 2) + "\n");
  return merged;
}
