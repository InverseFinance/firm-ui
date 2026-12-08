"use client";

import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { ADDRESSES } from "@/config/addresses";
import { apiGet } from "@/lib/api";
import { fetchMarketRewards, type ClaimableReward } from "@/lib/rewards";
import type { FirmMarket } from "@/types/firm";

/** Token prices from the Inverse API (keyed by coingeckoId or symbol). */
export function usePrices(): Record<string, number> {
  return usePricesQuery().data ?? {};
}

/** `usePrices` with its query state, for callers that need to wait on the first answer. */
export function usePricesQuery() {
  return useQuery({
    queryKey: ["firm", "prices"],
    queryFn: () => apiGet<Record<string, number>>("/prices?cacheFirst=true"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
}

export type PricedReward = ClaimableReward & { price: number; balanceUsd: number };

// priceKey first (coingeckoId), then the plain symbol — /api/prices mixes both — then
// the price the reward's source gave, if any
const priceOf = (prices: Record<string, number>, r: ClaimableReward) =>
  prices[r.priceKey] ?? prices[r.symbol] ?? r.usdPrice ?? 0;

const DOLA = ADDRESSES.DOLA.toLowerCase();

export function useMarketRewards(market: FirmMarket | undefined, escrow: Address | null) {
  const { address: account } = useAccount();
  const prices = usePrices();
  const query = useQuery({
    queryKey: ["firm", "rewards", market?.address, escrow, account],
    enabled: !!market?.hasClaimableRewards && !!escrow,
    queryFn: () => fetchMarketRewards(market!, escrow as Address, account),
    staleTime: 30_000,
    refetchInterval: 60_000,
  });

  const rewards: PricedReward[] = (query.data?.rewards ?? []).map((r) => {
    const price = priceOf(prices, r);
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

export type RewardingPosition = { market: FirmMarket; escrow: Address };

/**
 * Claimable rewards across several positions at once. Shares query keys with
 * `useMarketRewards`, so a `RewardsCard` mounted for the same market reads the
 * cache instead of re-fetching.
 */
export function useRewardsPortfolio(positions: RewardingPosition[]) {
  const { address: account } = useAccount();
  const prices = usePrices();
  const eligible = useMemo(
    () => positions.filter((p) => p.market.hasClaimableRewards),
    [positions],
  );

  const queries = useQueries({
    queries: eligible.map((p) => ({
      queryKey: ["firm", "rewards", p.market.address, p.escrow, account],
      queryFn: () => fetchMarketRewards(p.market, p.escrow, account),
      staleTime: 30_000,
      refetchInterval: 60_000,
      // one market's reads failing shouldn't hold the whole section on a skeleton
      retry: 1,
    })),
  });

  const entries = eligible.map((p, i) => {
    const rewards = queries[i]?.data?.rewards ?? [];
    const totalUsd = rewards.reduce((sum, r) => sum + r.balance * priceOf(prices, r), 0);
    const totalUsdDolaAtPeg = rewards.reduce(
      (sum, r) => sum + r.balance * (r.token.toLowerCase() === DOLA ? 1 : priceOf(prices, r)),
      0,
    );
    return { ...p, totalUsd, totalUsdDolaAtPeg };
  });

  return {
    // markets the user can actually claim from right now
    claimable: entries.filter((e) => e.totalUsd > 0.001).sort((a, b) => b.totalUsd - a.totalUsd),
    totalUsd: entries.reduce((s, e) => s + e.totalUsd, 0),
    /** `totalUsd` with DOLA rewards at $1 rather than their market price */
    totalUsdDolaAtPeg: entries.reduce((s, e) => s + e.totalUsdDolaAtPeg, 0),
    // skeleton only until the first market answers, then fill in as the rest land
    isLoading: queries.length > 0 && queries.every((q) => q.isPending),
  };
}
