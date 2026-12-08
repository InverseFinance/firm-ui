"use client";

import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Address } from "viem";
import { fetchMarkets, fetchDbrPrice, fetchDolaPrice } from "@/lib/markets";
import { inverseViewer, type MarketData } from "@/lib/viewer";
import type { FirmMarket } from "@/types/firm";

/**
 * Borrow-capacity fields we re-read from the FiRM viewer. The API refreshes on
 * its own cadence, so these can lag a user's own transaction by minutes; the
 * chain is the source of truth and the API is the fallback for anything the
 * viewer can't return.
 */
const FRESH_FIELDS = [
  "totalDebt",
  "dolaLiquidity",
  "leftToBorrow",
  "dailyLimit",
  "dailyBorrows",
  "ceiling",
  "borrowPaused",
] as const;

/**
 * Markets the viewer can read. The list call aggregates in a single eth_call, so
 * one market with a dead oracle feed reverts the whole batch — those keep API
 * data. Widen to `!m.isPhasingOut` if more feeds go stale.
 */
export const canReadOnchain = (m: FirmMarket) => !m.hasNowInvalidFeed;

export const ONCHAIN_MARKETS_KEY = ["firm", "markets", "onchain"] as const;

/** Live borrow-capacity data for every readable market, in one aggregate call. */
function useOnchainMarkets(markets: FirmMarket[]) {
  const addresses = useMemo(
    () =>
      markets
        .filter(canReadOnchain)
        .map((m) => m.address.toLowerCase() as Address)
        .sort(),
    [markets],
  );

  return useQuery({
    queryKey: [...ONCHAIN_MARKETS_KEY, addresses],
    enabled: addresses.length > 0,
    queryFn: () => inverseViewer().firm.getMarketListData(addresses),
    staleTime: 30_000,
    refetchInterval: 30_000,
  });
}

function mergeOnchain(
  markets: FirmMarket[],
  onchain: readonly MarketData<true>[] | undefined,
): FirmMarket[] {
  if (!onchain?.length) return markets;
  const byAddress = new Map(onchain.map((d) => [d.market.toLowerCase(), d]));
  return markets.map((m) => {
    const live = byAddress.get(m.address.toLowerCase());
    if (!live) return m;
    const fresh: Partial<FirmMarket> = {};
    for (const key of FRESH_FIELDS) fresh[key] = live[key] as never;
    return { ...m, ...fresh };
  });
}

export function useMarkets() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["firm", "markets"],
    queryFn: fetchMarkets,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });

  const apiMarkets = useMemo(() => query.data?.markets ?? [], [query.data]);
  const onchain = useOnchainMarkets(apiMarkets);
  const markets = useMemo(() => mergeOnchain(apiMarkets, onchain.data), [apiMarkets, onchain.data]);

  const refetchOnchain = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ONCHAIN_MARKETS_KEY }),
    [queryClient],
  );

  return {
    markets,
    timestamp: query.data?.timestamp,
    isLoading: query.isLoading,
    isError: query.isError,
    /** True once the borrow-capacity numbers come from the chain rather than the API. */
    isFresh: !!onchain.data,
    refetch: query.refetch,
    /** Re-read borrow capacity from the chain — call after a transaction lands. */
    refetchOnchain,
  };
}

export function useMarket(nameOrAddress?: string): {
  market: FirmMarket | undefined;
  isLoading: boolean;
  isFresh: boolean;
  refetchOnchain: () => void;
} {
  const { markets, isLoading, isFresh, refetchOnchain } = useMarkets();
  const key = nameOrAddress?.toLowerCase();
  const market = markets.find(
    (m) => m.name.toLowerCase() === key || m.address.toLowerCase() === key,
  );
  return { market, isLoading, isFresh, refetchOnchain };
}

/** The DBR price query itself, for a figure that waits on the price rather than show it at 0. */
export function useDbrPriceQuery(enabled = true) {
  return useQuery({
    queryKey: ["firm", "dbr-price"],
    queryFn: fetchDbrPrice,
    enabled,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
}

export function useDbrPrice(enabled = true) {
  return useDbrPriceQuery(enabled).data;
}

/**
 * DOLA's market price, `price` undefined until it's fetched. For figures that
 * mustn't assume the peg, like a swap's price impact.
 */
export function useDolaMarketPrice(): { price: number | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: ["firm", "dola-price"],
    queryFn: fetchDolaPrice,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return { price: query.data, isLoading: query.isLoading };
}

/** DOLA's market price, $1 until it's fetched. */
export function useDolaPrice() {
  return useDolaMarketPrice().price ?? 1;
}
