// DBR acquisition via Enso routing (@ensofinance/sdk).
// A "classic trade UI" buys DBR with any supported input token: Enso finds the
// best route (DEX aggregators + the DBR/DOLA Curve pool) and returns a single
// transaction. Quotes are read-only; execution approves the router (for ERC20s)
// then sends the route tx.
import { EnsoClient } from "@ensofinance/sdk";
import { getAccount } from "@wagmi/core";
import { formatUnits, parseUnits, type Address, type Hash, type Hex } from "viem";
import { mainnet } from "wagmi/chains";
import { wagmiConfig } from "@/lib/wagmi";
import { ADDRESSES, WETH_ADDRESS } from "@/config/addresses";
import { approval, deferred, sendTxCalls } from "@/lib/tx-send";

// Enso's sentinel for native ETH.
export const ENSO_NATIVE = "0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee" as Address;

// between Enso and Inverse TWG
export const FEE_SPLITTER = '0x93B3DCA766075b6d5AC786DB4213c9F7a59F184b' as Address;
export const ZAP_FEE_BPS = 10;

const CHAIN_ID = mainnet.id;
export const DEFAULT_DBR_SLIPPAGE_BPS = 100; // 1%

// The DBR docs key is intentionally rate-limited; set NEXT_PUBLIC_ENSO_API_KEY
// for production. https://docs.enso.build
const ENSO_API_KEY =
  process.env.NEXT_PUBLIC_ENSO_API_KEY || "1e02632d-6feb-4a75-a157-documentation";

let _client: EnsoClient | null = null;
function client(): EnsoClient {
  if (!_client) _client = new EnsoClient({ apiKey: ENSO_API_KEY });
  return _client;
}

export type BuyToken = {
  symbol: string;
  /** "native" for ETH; otherwise the ERC20 address. */
  address: Address;
  decimals: number;
  /** Address Enso expects (native sentinel for ETH). */
  ensoAddress: Address;
  /** Logo URL (sources from legacy variables/images.ts). */
  logo: string;
  isNative?: boolean;
  /** key into the /api/prices map (coingeckoId) for USD value. */
  priceKey?: string;
  /** full name, read on-chain for a pasted token */
  name?: string;
  /** pasted by the user rather than picked from BUY_TOKENS */
  isCustom?: boolean;
};

/** DefiLlama's icon for any Ethereum token, by address: the logo of tokens we don't list. */
export const llamaTokenIcon = (address: string) =>
  `https://token-icons.llamao.fi/icons/tokens/1/${address.toLowerCase()}?h=48&w=48`;

const INVERSE_ASSETS = "https://www.inverse.finance";
const CG = "https://assets.coingecko.com/coins/images";

/** DBR token logo (the trade's output). */
export const DBR_LOGO = `${INVERSE_ASSETS}/assets/v2/dbr.webp`;

// Tokens a user can spend to acquire DBR. DOLA routes through the DBR/DOLA pool;
// everything else is aggregated into the cheapest path by Enso.
export const BUY_TOKENS: BuyToken[] = [
  {
    symbol: "ETH",
    address: ENSO_NATIVE,
    ensoAddress: ENSO_NATIVE,
    decimals: 18,
    isNative: true,
    logo: `${CG}/279/small/ethereum.png`,
    priceKey: "ethereum",
  },
  {
    symbol: "WETH",
    address: WETH_ADDRESS,
    ensoAddress: WETH_ADDRESS,
    decimals: 18,
    logo: `${CG}/2518/small/weth.png`,
    priceKey: "weth",
  },
  {
    symbol: "USDC",
    address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    ensoAddress: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    decimals: 6,
    logo: `${CG}/6319/small/USD_Coin_icon.png`,
    priceKey: "usd-coin",
  },
  {
    symbol: "USDT",
    address: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    ensoAddress: "0xdAC17F958D2ee523a2206206994597C13D831ec7",
    decimals: 6,
    logo: `${CG}/325/small/Tether-logo.png`,
    priceKey: "tether",
  },
  {
    symbol: "DAI",
    address: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    ensoAddress: "0x6B175474E89094C44Da98b954EedeAC495271d0F",
    decimals: 18,
    logo: `${CG}/9956/small/4943.png?1636636734`,
    priceKey: "dai",
  },
  {
    symbol: "DOLA",
    address: ADDRESSES.DOLA as Address,
    ensoAddress: ADDRESSES.DOLA as Address,
    decimals: 18,
    logo: `${INVERSE_ASSETS}/assets/v2/dola-small.png`,
    priceKey: "dola-usd",
  },
  {
    symbol: "INV",
    address: ADDRESSES.INV as Address,
    ensoAddress: ADDRESSES.INV as Address,
    decimals: 18,
    logo: `${INVERSE_ASSETS}/assets/inv-square-dark.jpeg`,
    priceKey: "inverse-finance",
  },
];

const DBR = ADDRESSES.DBR as Address;
// Placeholder used only for read-only quoting when no wallet is connected.
const QUOTE_PLACEHOLDER = "0x1111111111111111111111111111111111111111" as Address;

export type EnsoQuote = {
  /** Output token received, in token units (`decimalsOut`). */
  amountOut: number;
  amountOutRaw: bigint;
  /** Price impact as a percentage (e.g. 0.42 = 0.42%), null if unknown. */
  priceImpactPerc: number | null;
  /** Effective output tokens per 1 input token. */
  rate: number;
  gas: string;
};

/** DBR-specific alias kept for the Get-DBR card. */
export type DbrQuote = EnsoQuote;

/** Read-only estimate of the `tokenOut` received for `amount` of `token`. */
export async function quoteEnsoSwap(
  token: BuyToken,
  amount: string,
  tokenOut: Address,
  decimalsOut: number,
  slippageBps: number = DEFAULT_DBR_SLIPPAGE_BPS,
): Promise<EnsoQuote> {
  const amountInRaw = parseUnits(amount || "0", token.decimals);
  const { address } = getAccount(wagmiConfig);
  const otherParams = ZAP_FEE_BPS > 0 ? { fee: [ZAP_FEE_BPS], feeReceiver: FEE_SPLITTER } : {};
  const route = await client().getRouteData({
    chainId: CHAIN_ID,
    fromAddress: (address as Address) ?? QUOTE_PLACEHOLDER,
    receiver: (address as Address) ?? QUOTE_PLACEHOLDER,
    spender: (address as Address) ?? QUOTE_PLACEHOLDER,
    amountIn: [amountInRaw.toString()],
    tokenIn: [token.ensoAddress],
    tokenOut: [tokenOut],
    slippage: slippageBps,
    routingStrategy: "router",
    ...otherParams,
  });

  const amountOutRaw = BigInt(route.amountOut);
  const amountOut = Number(formatUnits(amountOutRaw, decimalsOut));
  const amountInNum = Number(formatUnits(amountInRaw, token.decimals));
  const piRaw = route.priceImpact;
  const priceImpactPerc = piRaw === null || piRaw === undefined ? null : Number(piRaw) / 100;
  return {
    amountOut,
    amountOutRaw,
    priceImpactPerc,
    rate: amountInNum > 0 ? amountOut / amountInNum : 0,
    gas: String(route.gas ?? "0"),
  };
}

/**
 * Routes `amount` of `token` into `tokenOut` through Enso, delivering the output
 * to the connected wallet. Approves the Enso router for ERC20 inputs first.
 */
export async function executeEnsoSwap(
  token: BuyToken,
  amount: string,
  tokenOut: Address,
  slippageBps: number = DEFAULT_DBR_SLIPPAGE_BPS,
): Promise<Hash> {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Wallet not connected");
  const user = address as Address;
  const amountInRaw = parseUnits(amount || "0", token.decimals);
  if (amountInRaw <= 0n) throw new Error("Enter an amount");

  // ERC20 inputs must approve the Enso router (native ETH carries value instead).
  const approvals = token.isNative
    ? []
    : [
        approval(
          token.address,
          (
            await client().getApprovalData({
              chainId: CHAIN_ID,
              fromAddress: user,
              tokenAddress: token.address,
              amount: amountInRaw.toString(),
            })
          ).spender as Address,
          amountInRaw,
        ),
      ];
  const otherParams = ZAP_FEE_BPS > 0 ? { fee: [ZAP_FEE_BPS], feeReceiver: FEE_SPLITTER } : {};

  return sendTxCalls([
    ...approvals,
    // routed once the approval is confirmed, so the route is a fresh one
    deferred(async () => {
      const route = await client().getRouteData({
        chainId: CHAIN_ID,
        fromAddress: user,
        receiver: user,
        spender: user,
        amountIn: [amountInRaw.toString()],
        tokenIn: [token.ensoAddress],
        tokenOut: [tokenOut],
        slippage: slippageBps,
        routingStrategy: "router",
        ...otherParams,
      });
      return { to: route.tx.to as Address, data: route.tx.data as Hex, value: BigInt(route.tx.value || "0") };
    }),
  ]);
}

/** Read-only estimate of the DBR received for `amount` of `token`. */
export function quoteDbrPurchase(
  token: BuyToken,
  amount: string,
  slippageBps: number = DEFAULT_DBR_SLIPPAGE_BPS,
): Promise<DbrQuote> {
  return quoteEnsoSwap(token, amount, DBR, 18, slippageBps);
}

/** Buys DBR by routing `amount` of `token` through Enso into the wallet. */
export function executeDbrPurchase(
  token: BuyToken,
  amount: string,
  slippageBps: number = DEFAULT_DBR_SLIPPAGE_BPS,
): Promise<Hash> {
  return executeEnsoSwap(token, amount, DBR, slippageBps);
}
