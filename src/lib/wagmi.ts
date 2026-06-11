import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { mainnet } from "wagmi/chains";
import { fallback, http, unstable_connector } from "wagmi";
import { injected } from "wagmi/connectors";

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "firm-ui-dev";

const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL_MAINNET;

export const wagmiConfig = getDefaultConfig({
  appName: "FiRM",
  appDescription: "Fixed-Rate borrowing on FiRM by Inverse Finance",
  projectId,
  chains: [mainnet],
  transports: {
    // Prefer the connected wallet's own RPC for reads (no third-party rate limits,
    // always in sync with what the wallet sees); fall back to the configured HTTP
    // RPC (or viem's default public RPC) when no wallet is connected or the
    // connector transport fails.
    [mainnet.id]: fallback([
      unstable_connector(injected),
      http(rpcUrl || undefined),
    ]),
  },
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
