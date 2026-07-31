import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { type Config } from "wagmi";
import { sepolia } from "wagmi/chains";

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";

export const config: Config = getDefaultConfig({
  appName: "Vaultra",
  projectId: projectId || "placeholder",
  chains: [sepolia],
});
