// Deployed contract addresses on Sepolia
// Populated during Phase 11 deployment

export const addresses = {
  lendingPool: "" as `0x${string}`,
  priceOracle: "" as `0x${string}`,
  interestRateModel: "" as `0x${string}`,
} as const;

export type VaultraContracts = keyof typeof addresses;
