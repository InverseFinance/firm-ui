"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { apiGet } from "@/lib/api";
import { fetchMarketRewards, type ClaimableReward } from "@/lib/rewards";
import type { FirmMarket } from "@/types/firm";

/** Token prices from the Inverse API (keyed by coingeckoId or symbol). */
export function usePrices(): Record<string, number> {
  const query = useQuery({
    queryKey: ["firm", "prices"],
    queryFn: () => apiGet<Record<string, number>>("/prices?cacheFirst=true"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  return query.data ?? {};
}

export type PricedReward = ClaimableReward & { price: number; balanceUsd: number };

export function useMarketRewards(market: FirmMarket | undefined, escrow: Address | null) {
  const prices = usePrices();
  const query = useQuery({
    queryKey: ["firm", "rewards", market?.address, escrow],
    enabled: !!market?.hasClaimableRewards && !!escrow,
    queryFn: () => fetchMarketRewards(market!, escrow as Address),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const rewards: PricedReward[] = (query.data?.rewards ?? []).map((r) => {
    // priceKey first (coingeckoId), then the plain symbol — /api/prices mixes both
    const price = prices[r.priceKey] ?? prices[r.symbol] ?? 0;
    return { ...r, price, balanceUsd: r.balance * price };
  });

  return {
    rewards,
    extraRewardPools: query.data?.extraRewardPools ?? [],
    totalUsd: rewards.reduce((s, r) => s + r.balanceUsd, 0),
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}
