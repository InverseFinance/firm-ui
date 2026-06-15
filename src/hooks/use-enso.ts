"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { quoteDbrPurchase, type BuyToken, type DbrQuote } from "@/lib/enso";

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
