"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import {
  fetchAleData,
  getLeverageUpImpact,
  getLeverageDownImpact,
  type AleData,
  type LeverageImpact,
} from "@/lib/firm-ale";
import type { FirmMarket } from "@/types/firm";

/** On-chain ALE routing config for a market (also tells if leverage is available). */
export function useAleData(market: FirmMarket | undefined): { aleData: AleData | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: ["firm", "ale-data", market?.address],
    enabled: !!market,
    queryFn: () => fetchAleData(market!),
    staleTime: 5 * 60_000,
  });
  return { aleData: query.data, isLoading: query.isLoading };
}

export function useLeverageUpImpact(
  market: FirmMarket | undefined,
  aleData: AleData | undefined,
  leverageLevel: number,
  deposits: number,
  // collateral units — or DOLA when initialDepositIsDola
  initialDeposit: number,
  slippagePerc: string,
  dolaPrice: number,
  enabled: boolean,
  initialDepositIsDola = false,
  /** hand-typed borrow amount; quoted as-is instead of derived from the level */
  exactDolaAmount = 0,
  /** round a level-derived amount before pricing the collateral for it */
  roundDirection: "up" | "down" | null = null,
): { impact: LeverageImpact | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: [
      "firm",
      "leverage-up",
      market?.address,
      leverageLevel.toFixed(2),
      deposits.toFixed(6),
      initialDeposit.toFixed(6),
      slippagePerc,
      initialDepositIsDola,
      exactDolaAmount.toFixed(6),
      roundDirection,
    ],
    enabled: enabled && !!market && !!aleData && leverageLevel > 1 && deposits + initialDeposit > 0,
    queryFn: () =>
      getLeverageUpImpact(
        market!,
        aleData!,
        leverageLevel,
        deposits,
        initialDeposit,
        slippagePerc,
        dolaPrice,
        initialDepositIsDola,
        exactDolaAmount,
        roundDirection,
      ),
    staleTime: 12_000,
    refetchInterval: 12_000,
    placeholderData: keepPreviousData,
  });
  // "loading" while first-fetching OR while showing stale data for changed inputs
  // (keepPreviousData) — but NOT during a same-key background refetch (no flicker)
  return { impact: query.data, isLoading: (query.isFetching && !query.data) || query.isPlaceholderData };
}

export function useLeverageDownImpact(
  market: FirmMarket | undefined,
  aleData: AleData | undefined,
  collateralToWithdraw: number,
  slippagePerc: string,
  dolaPrice: number,
  enabled: boolean,
): { impact: LeverageImpact | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: ["firm", "leverage-down", market?.address, collateralToWithdraw.toFixed(6), slippagePerc],
    enabled: enabled && !!market && !!aleData && collateralToWithdraw > 0,
    queryFn: () => getLeverageDownImpact(market!, aleData!, collateralToWithdraw, slippagePerc, dolaPrice),
    staleTime: 20_000,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
  // "loading" while first-fetching OR while showing stale data for changed inputs
  // (keepPreviousData) — but NOT during a same-key background refetch (no flicker)
  return { impact: query.data, isLoading: (query.isFetching && !query.data) || query.isPlaceholderData };
}
