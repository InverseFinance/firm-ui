"use client";

// Protocol-wide stats from the Inverse API (positions, DBR holders/spenders,
// replenishments, liquidations) — mirrors the legacy firm/positions +
// transparency/dbr data sources.
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { apiGet } from "@/lib/api";
import { useMarkets } from "@/hooks/use-markets";
import type { FirmMarket } from "@/types/firm";

const STALE = 60_000;

export type RawFirmPosition = {
  marketIndex: number;
  user: string;
  deposits: number;
  debt: number;
  liquidatableDebt: number;
  dbrBalance?: number;
};

export type JoinedFirmPosition = RawFirmPosition & {
  market: FirmMarket;
  depositsUsd: number;
  borrowLimitPerc: number;
};

export function useFirmPositions() {
  const { markets } = useMarkets();
  const query = useQuery({
    queryKey: ["firm", "all-positions"],
    queryFn: () =>
      apiGet<{ nbUniqueUsers: number; positions: RawFirmPosition[]; timestamp: number }>(
        "/f2/firm-positions",
      ),
    staleTime: STALE,
    refetchInterval: 120_000,
  });

  const positions = useMemo<JoinedFirmPosition[]>(() => {
    if (!query.data || markets.length === 0) return [];
    return query.data.positions
      .map((p) => {
        const market = markets[p.marketIndex];
        if (!market) return null;
        const depositsUsd = p.deposits * market.price;
        const creditLimit = depositsUsd * market.collateralFactor;
        return {
          ...p,
          market,
          depositsUsd,
          borrowLimitPerc: creditLimit > 0 ? (p.debt / creditLimit) * 100 : p.debt > 0 ? 100 : 0,
        };
      })
      .filter(Boolean) as JoinedFirmPosition[];
  }, [query.data, markets]);

  const totals = useMemo(() => {
    const tvl = positions.reduce((s, p) => s + p.depositsUsd, 0);
    const debt = positions.reduce((s, p) => s + p.debt, 0);
    return { tvl, debt };
  }, [positions]);

  return {
    positions,
    totals,
    nbUniqueUsers: query.data?.nbUniqueUsers ?? 0,
    timestamp: query.data?.timestamp ?? 0,
    isLoading: query.isLoading,
  };
}

export type DbrHolder = {
  user: string;
  balance: number;
  signedBalance: number;
  deficit: number;
  debt: number;
};

export function useDbrHolders() {
  const query = useQuery({
    queryKey: ["firm", "dbr-holders"],
    queryFn: () =>
      apiGet<{
        timestamp: number;
        totalDebt: number;
        dbrHeldByAllUsers: number;
        activeDbrHolders: DbrHolder[];
      }>("/f2/dbr-deficits?v2"),
    staleTime: STALE,
    refetchInterval: 120_000,
  });

  const holders = query.data?.activeDbrHolders ?? [];
  const spenders = useMemo(
    () =>
      holders
        .filter((h) => h.debt > 0)
        .map((h) => {
          const dailyBurn = h.debt / 365;
          const daysLeft = dailyBurn > 0 ? h.signedBalance / dailyBurn : 0;
          return {
            ...h,
            dailyBurn,
            monthlyBurn: (dailyBurn * 365) / 12,
            depletionTimestamp: dailyBurn > 0 ? Date.now() + daysLeft * 86_400_000 : null,
          };
        }),
    [holders],
  );

  return {
    holders,
    spenders,
    totalDebt: query.data?.totalDebt ?? 0,
    dbrHeldByAllUsers: query.data?.dbrHeldByAllUsers ?? 0,
    isLoading: query.isLoading,
  };
}

export type MarketTvl = { tvl: number; market: { name: string; address: string } };

export function useFirmTvl() {
  const query = useQuery({
    queryKey: ["firm", "tvl"],
    queryFn: () =>
      apiGet<{ firmTotalTvl: number; firmTvls: MarketTvl[] }>("/f2/tvl?cacheFirst=true"),
    staleTime: STALE,
    refetchInterval: 120_000,
  });
  return {
    totalTvl: query.data?.firmTotalTvl ?? 0,
    tvls: query.data?.firmTvls ?? [],
    isLoading: query.isLoading,
  };
}

export type Replenishment = {
  txHash: string;
  timestamp: number;
  account: string;
  replenisher: string;
  marketAddress: string;
  deficit: number;
  replenishmentCost: number;
  replenisherReward: number;
};

export function useReplenishments() {
  const query = useQuery({
    queryKey: ["firm", "replenishments"],
    queryFn: () => apiGet<{ events: Replenishment[] }>("/f2/last-dbr-replenishments"),
    staleTime: STALE,
  });
  return { events: query.data?.events ?? [], isLoading: query.isLoading };
}

export type Liquidation = {
  txHash: string;
  timestamp: number;
  borrower: string;
  liquidator: string;
  marketAddress: string;
  repaidDebt: number;
  liquidatorReward: number;
};

export function useLiquidations() {
  const query = useQuery({
    queryKey: ["firm", "liquidations"],
    queryFn: () => apiGet<{ liquidations: Liquidation[] }>("/transparency/firm-liquidations"),
    staleTime: STALE,
  });
  return { liquidations: query.data?.liquidations ?? [], isLoading: query.isLoading };
}
