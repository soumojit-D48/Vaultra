import { addresses } from "@vaultra/shared/addresses/sepolia";
import type { VaultraContracts } from "@vaultra/shared/addresses/sepolia";

export function getContractAddress(name: VaultraContracts): `0x${string}` {
  return addresses[name];
}
