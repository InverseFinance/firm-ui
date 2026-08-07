"use client";

// sINV (staked INV) stats from the Inverse API (/api/inv-staking). APYs come
// back already as percents, same as the sibling dola-staking endpoint.
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

type InvStakingResponse = {
  apy: number; // realized
  projectedApy: number;
  invMarketPrice: number;
  sInvTotalAssets: number; // in INV
};

export function useInvStaking() {
  const query = useQuery({
    queryKey: ["firm", "inv-staking"],
    queryFn: () => apiGet<InvStakingResponse>("/inv-staking"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const d = query.data;
  return {
    apy: d?.apy ?? 0,
    projectedApy: d?.projectedApy ?? 0,
    tvlUsd: (d?.sInvTotalAssets ?? 0) * (d?.invMarketPrice ?? 0),
    isLoading: query.isLoading,
  };
}
