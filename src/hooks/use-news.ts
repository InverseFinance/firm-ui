"use client";

import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useMarkets, useDbrPrice } from "@/hooks/use-markets";
import { useFirmTvl } from "@/hooks/use-firm-stats";
import { calculateNetApy } from "@/lib/firm-math";
import { isStableMarket, isLpMarket } from "@/lib/markets";
import type { FirmMarket } from "@/types/firm";

export type SDolaStats = { apy?: number; tvl?: number };

/** sDOLA staking APY + TVL (from the DOLA-staking endpoint). */
export function useSDolaStats(): SDolaStats {
  const query = useQuery({
    queryKey: ["news", "sdola-stats"],
    queryFn: () => apiGet<{ apy: number; tvlUsd: number }>("/dola-staking"),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  return { apy: query.data?.apy, tvl: query.data?.tvlUsd };
}

export type InvData = { price?: number; change24h?: number };

/** INV spot price + 24h change from CoinGecko (CORS-enabled public endpoint). */
export function useInvData(): InvData {
  const query = useQuery({
    queryKey: ["news", "inv-cg"],
    queryFn: async (): Promise<InvData> => {
      const res = await fetch(
        "https://api.coingecko.com/api/v3/simple/price?ids=inverse-finance&vs_currencies=usd&include_24hr_change=true",
      );
      if (!res.ok) throw new Error(`coingecko ${res.status}`);
      const j = (await res.json()) as Record<string, { usd?: number; usd_24h_change?: number }>;
      const d = j["inverse-finance"];
      return { price: d?.usd, change24h: d?.usd_24h_change };
    },
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });
  return query.data ?? {};
}

/**
 * The stable-collateral FiRM market with the highest net-yield at max leverage
 * (stablecoins + LPs, borrowable, live) — the "top leveraged stable".
 */
export function useTopNetYieldMarket(): { market?: FirmMarket; netApy: number; tvl: number } {
  const { markets } = useMarkets();
  const dbr = useDbrPrice();
  const { tvls } = useFirmTvl();
  const dbrPriceUsd = dbr?.priceUsd ?? 0;

  let best: FirmMarket | undefined;
  let bestApy = -Infinity;
  for (const m of markets) {
    if (m.isPhasingOut || m.borrowPaused || m.isLeverageComingSoon || m.leftToBorrow < 1) continue;
    // stable side only: stablecoins + LPs
    if (!(isStableMarket(m) || isLpMarket(m))) continue;
    const na = calculateNetApy(m.supplyApy + (m.extraApy || 0), m.collateralFactor, dbrPriceUsd);
    if (na > bestApy) {
      bestApy = na;
      best = m;
    }
  }
  const tvl = best
    ? (tvls.find((t) => t.market.address.toLowerCase() === best!.address.toLowerCase())?.tvl ?? 0)
    : 0;
  return { market: best, netApy: best ? bestApy : 0, tvl };
}
