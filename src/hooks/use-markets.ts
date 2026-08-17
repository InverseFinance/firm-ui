"use client";

import { useQuery } from "@tanstack/react-query";
import { fetchMarkets, fetchDbrPrice, fetchDolaPrice } from "@/lib/markets";
import type { FirmMarket } from "@/types/firm";

export function useMarkets() {
  const query = useQuery({
    queryKey: ["firm", "markets"],
    queryFn: fetchMarkets,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return {
    markets: query.data?.markets ?? [],
    timestamp: query.data?.timestamp,
    isLoading: query.isLoading,
    isError: query.isError,
    refetch: query.refetch,
  };
}

export function useMarket(nameOrAddress?: string): {
  market: FirmMarket | undefined;
  isLoading: boolean;
} {
  const { markets, isLoading } = useMarkets();
  const key = nameOrAddress?.toLowerCase();
  const market = markets.find(
    (m) => m.name.toLowerCase() === key || m.address.toLowerCase() === key,
  );
  return { market, isLoading };
}

export function useDbrPrice(enabled = true) {
  const query = useQuery({
    queryKey: ["firm", "dbr-price"],
    queryFn: fetchDbrPrice,
    enabled,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return query.data;
}

export function useDolaPrice() {
  const query = useQuery({
    queryKey: ["firm", "dola-price"],
    queryFn: fetchDolaPrice,
    staleTime: 60_000,
    refetchInterval: 60_000,
  });
  return query.data ?? 1;
}
