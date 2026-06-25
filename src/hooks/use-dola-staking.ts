"use client";

// sDOLA savings stats from the Inverse API (/api/dola-staking): the realized &
// projected staking APY and the TVL (DOLA staked × DOLA price). Shares the query
// key with useDbrIssuance so both read from a single network request.
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

type DolaStakingResponse = {
  apy: number; // realized APY, already a percent (e.g. 12.5 = 12.5%)
  projectedApy: number;
  tvlUsd: number;
  sDolaTotalAssets: number;
  sDolaSupply: number;
  dolaPriceUsd: number;
};

export function useDolaStaking() {
  const query = useQuery({
    queryKey: ["firm", "dola-staking"],
    queryFn: () => apiGet<DolaStakingResponse>("/dola-staking"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const d = query.data;
  return {
    apy: d?.apy ?? 0,
    projectedApy: d?.projectedApy ?? 0,
    tvlUsd: d?.tvlUsd ?? 0,
    sDolaTotalAssets: d?.sDolaTotalAssets ?? 0,
    isLoading: query.isLoading,
  };
}
