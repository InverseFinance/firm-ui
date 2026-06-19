"use client";

import { useMemo } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useAccount, useBalance, useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { ERC20_ABI } from "@/config/abis";
import { usePrices } from "@/hooks/use-rewards";
import { BUY_TOKENS, quoteDbrPurchase, quoteEnsoSwap, type BuyToken, type DbrQuote, type EnsoQuote } from "@/lib/enso";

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
    queryKey: ["enso", "swap-quote", token.symbol, tokenOut, amount, slippageBps, address ?? "anon"],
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
