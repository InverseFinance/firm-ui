"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { parseUnits } from "viem";
import { approxDbrAndDolaNeeded, DEFAULT_DBR_BUY_SLIPPAGE, type DbrApprox } from "@/lib/firm-tx";

/**
 * Live on-chain estimate of the DBR (and extra DOLA) needed to cover borrowing
 * `borrowAmount` DOLA for `durationDays`, via the helper's Curve approximation.
 */
export function useDbrApprox(
  borrowAmount: string,
  durationDays: number,
  enabled: boolean,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): { approx: DbrApprox | undefined; isLoading: boolean; isError: boolean } {
  const amountNum = parseFloat(borrowAmount) || 0;
  const query = useQuery({
    queryKey: ["firm", "dbr-approx", borrowAmount, durationDays, String(slippagePerc)],
    enabled: enabled && amountNum > 0 && durationDays > 0,
    queryFn: () => approxDbrAndDolaNeeded(parseUnits(borrowAmount, 18), durationDays, slippagePerc),
    staleTime: 20_000,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
  return { approx: query.data, isLoading: query.isFetching && !query.data, isError: query.isError };
}
