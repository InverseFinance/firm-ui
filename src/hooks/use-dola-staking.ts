"use client";

// sDOLA savings stats from the Inverse API (/api/dola-staking): the realized &
// projected staking APY and the TVL (DOLA staked × DOLA price). Shares the query
// key with useDbrIssuance so both read from a single network request.
//
// With `{ live: true }` the vault's totalAssets/totalSupply are read straight
// from the chain and the rates are recomputed from them (see lib/staking-apy);
// the revenue figures still come from the API. The API snapshot stays the
// fallback, so a failed or pending RPC read just leaves the cached numbers.
import { useQuery } from "@tanstack/react-query";
import { useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { apiGet } from "@/lib/api";
import { ADDRESSES } from "@/config/addresses";
import { SVAULT_ABI } from "@/config/abis";
import { useDbrPrice } from "@/hooks/use-markets";
import { calcVaultRates } from "@/lib/staking-apy";

const SDOLA = ADDRESSES.sDola as Address;

type DolaStakingResponse = {
  apy: number; // realized APY, already a percent (e.g. 12.5 = 12.5%)
  projectedApy: number;
  tvlUsd: number;
  sDolaTotalAssets: number; // in DOLA
  sDolaSupply: number;
  sDolaExRate: number; // sDOLA → DOLA
  dolaPriceUsd: number;
  dbrRatePerDola: number; // DBR/year per DOLA staked
  weeklyRevenue: number; // current epoch, so far
  pastWeekRevenue: number; // the epoch the realized APY is derived from
};

const toNum = (v: unknown) => (typeof v === "bigint" ? Number(formatUnits(v, 18)) : 0);

export function useDolaStaking({ live = false }: { live?: boolean } = {}) {
  const query = useQuery({
    queryKey: ["firm", "dola-staking"],
    queryFn: () => apiGet<DolaStakingResponse>("/dola-staking"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const d = query.data;

  const onchain = useReadContracts({
    query: { enabled: live, refetchInterval: 30_000 },
    contracts: [
      { address: SDOLA, abi: SVAULT_ABI, functionName: "totalAssets" },
      { address: SDOLA, abi: SVAULT_ABI, functionName: "totalSupply" },
    ],
  });
  const dbrPriceUsd = useDbrPrice(live)?.priceUsd ?? 0;

  const liveTotalAssets = toNum(onchain.data?.[0]?.result);
  const liveSupply = toNum(onchain.data?.[1]?.result);

  // the recompute needs the API's revenue figures, so it only kicks in once both
  // the chain read and the snapshot have landed
  const rates =
    liveTotalAssets > 0 && d
      ? calcVaultRates({
          totalAssets: liveTotalAssets,
          weeklyRevenue: d.weeklyRevenue,
          pastWeekRevenue: d.pastWeekRevenue,
          dbrRatePerDola: d.dbrRatePerDola,
          dbrPriceUsd,
        })
      : null;

  const dolaPriceUsd = d?.dolaPriceUsd ?? 1;
  const totalAssets = liveTotalAssets || d?.sDolaTotalAssets || 0;
  const supply = liveSupply || d?.sDolaSupply || 0;

  return {
    apy: rates?.apy ?? d?.apy ?? 0,
    // the forecast half of the projection is priced in DBR — without a price
    // it collapses to the realized part, so keep the API value instead
    projectedApy: (dbrPriceUsd > 0 ? rates?.projectedApy : undefined) ?? d?.projectedApy ?? 0,
    tvlUsd: liveTotalAssets > 0 ? liveTotalAssets * dolaPriceUsd : (d?.tvlUsd ?? 0),
    sDolaTotalAssets: totalAssets,
    sDolaExRate: totalAssets > 0 && supply > 0 ? totalAssets / supply : (d?.sDolaExRate ?? 0),
    dolaPriceUsd,
    isLoading: query.isLoading,
    refetch: () => {
      query.refetch();
      onchain.refetch();
    },
  };
}
