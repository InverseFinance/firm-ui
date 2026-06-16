"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import type { Address } from "viem";
import { quoteDbrPurchase, quoteEnsoSwap, type BuyToken, type DbrQuote, type EnsoQuote } from "@/lib/enso";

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
