import { apiGet } from "@/lib/api";
import { FIRM_MARKETS_BY_ADDRESS } from "@/config/firm-markets";
import type { FirmMarket, FirmMarketLive } from "@/types/firm";

type FixedMarketsResponse = {
  timestamp: number;
  markets: (FirmMarketLive & { name: string; address: string })[];
};

/**
 * Fetch live market data from the API and merge it with our static config
 * (which carries the advanced flags the API doesn't expose: ALE config,
 * convex rewards, gov links, phasing-out metadata, etc.).
 */
export async function fetchMarkets(): Promise<{ markets: FirmMarket[]; timestamp: number }> {
  const data = await apiGet<FixedMarketsResponse>("/f2/fixed-markets?cacheFirst=true");
  const markets = (data.markets || []).map((live) => {
    const staticCfg = FIRM_MARKETS_BY_ADDRESS[live.address?.toLowerCase()] || {};
    // Static config wins for advanced/hand-maintained flags; live wins for numbers.
    return { ...staticCfg, ...live } as FirmMarket;
  });
  return { markets, timestamp: data.timestamp };
}

export type DbrPrice = {
  timestamp: number;
  priceOnBalancer: number;
  priceDola: number;
  priceUsd: number;
};

export async function fetchDbrPrice(): Promise<DbrPrice> {
  return apiGet<DbrPrice>("/dbr?cacheFirst=true");
}

export type DolaPrice = { "dola-usd": number };

export async function fetchDolaPrice(): Promise<number> {
  const data = await apiGet<DolaPrice>("/dola-price");
  return data["dola-usd"] ?? 1;
}

// Market categorisation helpers (mirrors F2Markets list filters).
export function isLpMarket(m: FirmMarket): boolean {
  return !!m.underlying?.isLP;
}
export function isStableMarket(m: FirmMarket): boolean {
  return !!m.underlying?.isStable;
}
export function isBtcOrEth(m: FirmMarket): boolean {
  return /btc|eth/i.test(m.name);
}
export function isCurveConvex(m: FirmMarket): boolean {
  return /crv|cvx/i.test(m.name) && !/crvusd/i.test(m.name);
}
