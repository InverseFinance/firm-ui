import { connectorsForWallets, type Wallet } from "@rainbow-me/rainbowkit";
import { safeWallet, ledgerWallet, metaMaskWallet } from "@rainbow-me/rainbowkit/wallets";
import { mainnet } from "wagmi/chains";
import { createConfig, createConnector, fallback, http, unstable_connector } from "wagmi";
import { injected, safe } from "wagmi/connectors";

import {
  walletConnectWallet,
  injectedWallet,
  rabbyWallet,
} from '@rainbow-me/rainbowkit/wallets';
import { safeWalletConnectWallet } from "@/lib/safe-walletconnect";

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "firm-ui-dev";

const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL_MAINNET;
// another RPC, for when the main one fails: down, rate-limited, timing out
const fallbackRpcUrl = process.env.NEXT_PUBLIC_RPC_URL_FALLBACK;

/**
 * The configured RPCs over HTTP, in order: the main one (viem's default for
 * mainnet when unset), then the fallback. In a fallback transport, a request
 * that fails on one (an error, a 429, a timeout) goes to the next; a call that
 * reverts doesn't, as it would anywhere. Each request starts with the main one.
 */
export const rpcTransports = [http(rpcUrl || undefined), ...(fallbackRpcUrl ? [http(fallbackRpcUrl)] : [])];

// RainbowKit's Safe App wallet (the Safe, when FiRM is opened in Safe{Wallet}),
// waiting longer for the Safe's info: Safe{Wallet} can take more than the
// connector's default 10ms to answer from its iframe
const safeAppWallet = (): Wallet => ({
  ...safeWallet(),
  createConnector: (walletDetails) =>
    createConnector((config) => ({ ...safe({ unstable_getInfoTimeout: 1_000 })(config), ...walletDetails })),
});

const connectors = connectorsForWallets(
  [
    {
      groupName: 'Recommended',
      wallets: [
        injectedWallet,
        rabbyWallet,
        metaMaskWallet,
        walletConnectWallet,
        // a Safe multisig over WalletConnect, with batched transactions
        safeWalletConnectWallet,
        ledgerWallet,
        safeAppWallet,
      ],
    },
  ],
  {
    appName: "FiRM",
    appDescription: "Fixed-Rate borrowing on FiRM by Inverse Finance",
    // what Safe{Wallet} and other WalletConnect wallets show of the app
    appIcon: "https://www.inverse.finance/assets/inv-square-dark.jpeg",
    projectId,
  }
);

export const wagmiConfig = createConfig({
  chains: [mainnet],
  transports: {
    // Prefer the connected wallet's own RPC for reads (no third-party rate limits,
    // always in sync with what the wallet sees); fall back to the configured HTTP
    // RPCs (rpcTransports) when no wallet is connected or the connector transport
    // fails.
    [mainnet.id]: fallback([unstable_connector(injected), ...rpcTransports]),
  },
  connectors,
  ssr: true,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}

// Direct HTTP-only client for gas-heavy view calls (e.g. the helper's 20-iteration
// DBR approximation). Wallet RPCs reached via unstable_connector sometimes cap
// eth_call gas and revert — and viem's fallback treats reverts as deterministic,
// so it won't retry them on the next transport. Use this as an explicit retry.
import { createPublicClient } from "viem";

export const httpPublicClient = createPublicClient({
  chain: mainnet,
  transport: fallback(rpcTransports),
});
