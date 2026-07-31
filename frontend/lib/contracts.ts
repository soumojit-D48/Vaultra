import { addresses } from "@vaultra/shared/addresses/sepolia";
import type { VaultraContracts } from "@vaultra/shared/addresses/sepolia";

import LendingPoolAbi from "@vaultra/shared/abis/LendingPool.json";
import PriceOracleAbi from "@vaultra/shared/abis/PriceOracle.json";
import InterestRateModelAbi from "@vaultra/shared/abis/InterestRateModel.json";
import MockERC20Abi from "@vaultra/shared/abis/MockERC20.json";

export function getContractAddress(name: VaultraContracts): `0x${string}` {
  return addresses[name];
}

export const abis = {
  LendingPool: LendingPoolAbi as typeof LendingPoolAbi,
  PriceOracle: PriceOracleAbi as typeof PriceOracleAbi,
  InterestRateModel: InterestRateModelAbi as typeof InterestRateModelAbi,
  MockERC20: MockERC20Abi as typeof MockERC20Abi,
} as const;

export const contractConfig = {
  lendingPool: {
    address: addresses.lendingPool,
    abi: abis.LendingPool,
  },
  priceOracle: {
    address: addresses.priceOracle,
    abi: abis.PriceOracle,
  },
  interestRateModel: {
    address: addresses.interestRateModel,
    abi: abis.InterestRateModel,
  },
} as const;
