"use client";

import { useMemo } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import { formatUnits, hexToString, parseAbi, zeroAddress, type Address, type Hex } from "viem";
import { ERC20_ABI } from "@/config/abis";
import { usePrices } from "@/hooks/use-rewards";
import {
  BUY_TOKENS,
  llamaTokenIcon,
  quoteDbrPurchase,
  quoteEnsoSwap,
  type BuyToken,
  type DbrQuote,
  type EnsoQuote,
} from "@/lib/enso";
import { shortAddress } from "@/lib/format";

export type TokenBalance = { balance: number; usd: number };

/**
 * Connected wallet's balance (and USD worth at the oracle price) for every
 * BUY_TOKEN — one multicall for the ERC20s plus the native ETH balance.
 * Returns a map keyed by token symbol.
 */
export function useBuyTokenBalances(): Record<string, TokenBalance> {
  const { address } = useAccount();
  const prices = usePrices();
  const erc20 = BUY_TOKENS.filter((t) => !t.isNative);

  const { data: native } = useBalance({ address, query: { enabled: !!address, refetchInterval: 30_000 } });
  const { data } = useReadContracts({
    query: { enabled: !!address, refetchInterval: 30_000 },
    contracts: address
      ? erc20.map((t) => ({ address: t.address, abi: ERC20_ABI, functionName: "balanceOf", args: [address] }))
      : [],
  });

  return useMemo(() => {
    const map: Record<string, TokenBalance> = {};
    for (const t of BUY_TOKENS) {
      let balance = 0;
      if (t.isNative) {
        balance = native ? Number(formatUnits(native.value, t.decimals)) : 0;
      } else {
        const i = erc20.findIndex((x) => x.symbol === t.symbol);
        const raw = data?.[i]?.result as bigint | undefined;
        balance = raw ? Number(formatUnits(raw, t.decimals)) : 0;
      }
      const price = (t.priceKey ? prices[t.priceKey] : undefined) ?? prices[t.symbol] ?? 0;
      map[t.symbol] = { balance, usd: balance * price };
    }
    return map;
    // erc20 is derived from the static BUY_TOKENS list — stable
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, native, prices]);
}

/**
 * Live Enso quote for buying DBR with `amount` of `token`. Debounced by the
 * caller's `amount` string; keeps the previous quote visible while refetching.
 */
export function useDbrQuote(
  token: BuyToken,
  amount: string,
  slippageBps: number,
): { quote: DbrQuote | undefined; isLoading: boolean; isError: boolean } {
  const { address } = useAccount();
  const amountNum = parseFloat(amount) || 0;
  const query = useQuery({
    queryKey: ["enso", "dbr-quote", token.symbol, amount, slippageBps, address ?? "anon"],
    enabled: amountNum > 0,
    queryFn: () => quoteDbrPurchase(token, amount, slippageBps),
    staleTime: 15_000,
    refetchInterval: 20_000,
    retry: 1,
    placeholderData: keepPreviousData,
  });
  return {
    quote: query.data,
    isLoading: query.isFetching && !query.data,
    isError: query.isError,
  };
}

/**
 * Live Enso quote for routing `amount` of `token` into an arbitrary output
 * token (e.g. a market's collateral, for zap-in).
 */
export function useEnsoSwapQuote(
  token: BuyToken,
  amount: string,
  tokenOut: Address,
  decimalsOut: number,
  slippageBps: number,
  enabled = true,
): { quote: EnsoQuote | undefined; isLoading: boolean; isError: boolean } {
  const { address } = useAccount();
  const amountNum = parseFloat(amount) || 0;
  const query = useQuery({
    // by address: a pasted token can reuse a listed token's symbol
    queryKey: ["enso", "swap-quote", token.ensoAddress, tokenOut, amount, slippageBps, address ?? "anon"],
    enabled: enabled && amountNum > 0,
    queryFn: () => quoteEnsoSwap(token, amount, tokenOut, decimalsOut, slippageBps),
    staleTime: 15_000,
    refetchInterval: 20_000,
    retry: 1,
    placeholderData: keepPreviousData,
  });
  return {
    quote: query.data,
    isLoading: query.isFetching && !query.data,
    isError: query.isError,
  };
}

// a few early tokens (MKR, SAI…) return their symbol and name as bytes32
const BYTES32_METADATA_ABI = parseAbi([
  "function symbol() view returns (bytes32)",
  "function name() view returns (bytes32)",
]);

/** A string read either way, trimmed; null when neither call gave one. */
function readText(asString: unknown, asBytes32: unknown): string | null {
  const text =
    typeof asString === "string"
      ? asString
      : typeof asBytes32 === "string"
        ? hexToString(asBytes32 as Hex, { size: 32 })
        : "";
  // control characters (bytes32 padding included) have no business in a label
  const clean = text.replace(/[\u0000-\u001f]/g, "").trim();
  return clean ? clean.slice(0, 40) : null;
}

export type CustomTokenLookup =
  | { status: "idle" | "loading" | "invalid" }
  | { status: "ok"; token: BuyToken; balance: number };

/**
 * Reads a pasted address as an ERC-20, so it can be zapped from without being
 * on BUY_TOKENS: its decimals (no decimals, no token), symbol and name, and the
 * connected wallet's balance.
 */
export function useCustomToken(address: Address | undefined): CustomTokenLookup {
  const { address: account } = useAccount();
  const { data, isLoading } = useReadContracts({
    allowFailure: true,
    query: { enabled: !!address, staleTime: 60_000 },
    contracts: address
      ? ([
          { address, abi: ERC20_ABI, functionName: "decimals" },
          { address, abi: ERC20_ABI, functionName: "symbol" },
          { address, abi: ERC20_ABI, functionName: "name" },
          { address, abi: BYTES32_METADATA_ABI, functionName: "symbol" },
          { address, abi: BYTES32_METADATA_ABI, functionName: "name" },
          { address, abi: ERC20_ABI, functionName: "balanceOf", args: [account ?? zeroAddress] },
        ] as const)
      : [],
  });

  return useMemo<CustomTokenLookup>(() => {
    if (!address) return { status: "idle" };
    if (isLoading || !data) return { status: "loading" };
    const [decimals, symbol, name, symbol32, name32, balance] = data;
    // anything past 36 decimals isn't a token anyone means to trade
    if (decimals?.status !== "success" || Number(decimals.result) > 36) return { status: "invalid" };
    const d = Number(decimals.result);
    const sym = readText(symbol?.result, symbol32?.result) ?? shortAddress(address, 4, false);
    const raw = account && balance?.status === "success" ? (balance.result as bigint) : 0n;
    return {
      status: "ok",
      token: {
        symbol: sym,
        name: readText(name?.result, name32?.result) ?? sym,
        address,
        ensoAddress: address,
        decimals: d,
        logo: llamaTokenIcon(address),
        isCustom: true,
      },
      balance: Number(formatUnits(raw, d)),
    };
  }, [address, account, data, isLoading]);
}
