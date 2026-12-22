import { createPublicClient, fallback, http } from "viem";
import { mainnet } from "viem/chains";

// The server's mainnet reads: the app's RPCs, its main one then its fallback (as lib/wagmi.ts's
// rpcTransports, which can't be imported here: that module sets up the wallets), viem's default without
// either
const rpcUrl = process.env.NEXT_PUBLIC_RPC_URL_MAINNET;
const fallbackRpcUrl = process.env.NEXT_PUBLIC_RPC_URL_FALLBACK;

export const mainnetServerClient = createPublicClient({
  chain: mainnet,
  transport: fallback([http(rpcUrl || undefined), ...(fallbackRpcUrl ? [http(fallbackRpcUrl)] : [])]),
});
