import { zeroAddress } from "viem";
import { apiGet } from "@/lib/api";
import { FIRM_MARKETS_BY_ADDRESS } from "@/config/firm-markets";
import type { FirmMarket, FirmMarketConfig, FirmMarketLive } from "@/types/firm";

type FixedMarketsResponse = {
  timestamp: number;
  markets: (FirmMarketLive & { name: string; address: string; collateral?: string })[];
};

/**
 * Fetch live market data from the API and merge it with our static config
 * (which carries the advanced flags the API doesn't expose: ALE config,
 * convex rewards, gov links, phasing-out metadata, etc.).
 */
export async function fetchMarkets(): Promise<{ markets: FirmMarket[]; timestamp: number }> {
  const data = await apiGet<FixedMarketsResponse>("/f2/fixed-markets?t=1&cacheFirst=true");
  const markets = (data.markets || []).map((live) => {
    const staticCfg: Partial<FirmMarketConfig> = FIRM_MARKETS_BY_ADDRESS[live.address?.toLowerCase()] || {};
    // Static config wins for advanced/hand-maintained flags; live wins for numbers.
    const market = { ...staticCfg, ...live } as FirmMarket;
    // Listed before the proposal adding it executed: the API can't read the market
    // on-chain yet and zeroes it out, collateral included. Keep the token we know.
    if (live.collateral === zeroAddress && !market.isPhasingOut) {
      return {
        ...market,
        collateral: staticCfg.collateral ?? live.underlying?.address ?? zeroAddress,
        decimals: live.underlying?.decimals ?? 18,
        isComingSoon: true,
      };
    }
    return market;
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
/** Stablecoins and stable LPs, the stable side of FiRM's collateral. */
export function isStableCollateral(m: FirmMarket): boolean {
  return isStableMarket(m) || isLpMarket(m);
}
/**
 * Whether a Pendle market's PT has matured. Pendle then only redeems it, 1:1 for its
 * asset: it's no longer sold, so leverage can't buy any, while deleverage redeems it.
 * From the API's flag, or the expiry, should the API's cached data predate it.
 */
export function isPtMatured(m: FirmMarket, now = Date.now()): boolean {
  return !!m.isPendle && (!!m.isPendleMatured || (!!m.expiry && now >= Date.parse(m.expiry)));
}

export type StatsCategoryKey = "all" | "btceth" | "stables" | "nonstable";

/** Collateral categories the stats tabs filter by. Stables and Non-stable split
 *  the markets between them, so nothing lands in both. */
export const STATS_CATEGORIES: { key: StatsCategoryKey; label: string; match: (m: FirmMarket) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "btceth", label: "BTC / ETH", match: isBtcOrEth },
  { key: "stables", label: "Stables", match: isStableCollateral },
  { key: "nonstable", label: "Non-stable", match: (m) => !isStableCollateral(m) },
];

// Logos for LP pool tokens (address → image), used to render dual-logo LP icons.
// Sourced from the legacy variables/images.ts.
export const LP_PAIR_IMAGES: Record<string, string> = {
  "0x865377367054516e17014ccded1e7d814edc9ce4": "https://www.inverse.finance/assets/v2/dola-small.png", // DOLA
  "0xb45ad160634c528cc3d2926d9807104fa3157305": "https://assets.coingecko.com/coins/images/35495/standard/sDOLAlogoFINAL.png?1708922289", // sDOLA
  "0xf939e0a03fb07f59a73314e73794be0e57ac1b4e": "https://assets.coingecko.com/coins/images/30118/standard/0xf939e0a03fb07f59a73314e73794be0e57ac1b4e.png?1721097561", // crvUSD
  "0x0655977feb2f289a4ab78af67bab0d17aab84367": "https://assets.coingecko.com/coins/images/51712/standard/scrvusd.jpg?1746671018", // scrvUSD
  "0x9d39a5de30e57443bff2a8307a4256c8797a3497": "https://assets.coingecko.com/coins/images/33669/standard/sUSDe-Symbol-Color.png?1716307680", // sUSDe
  "0xa3931d71877c0e7a3148cb7eb4463524fec27fbd": "https://cdn.jsdelivr.net/gh/curvefi/curve-assets/images/assets/0xa3931d71877c0e7a3148cb7eb4463524fec27fbd.png", // sUSDS
  "0x15700b564ca08d9439c58ca5053166e8317aa138": "https://assets.coingecko.com/coins/images/39494/standard/deUSD_Logo_%281%29.png?1723689002", // deUSD
  "0x66a1e37c9b0eaddca17d3662d6c05f4decf3e110": "https://assets.coingecko.com/coins/images/40008/standard/USR_LOGO.png?1725222638", // USR
  "0x1202f5c7b4b9e47a1a484e8b270be34dbbc75055": "https://assets.coingecko.com/coins/images/40008/standard/USR_LOGO.png?1725222638", // wstUSR (USR logo, like legacy)
  "0x3175df0976dfa876431c2e9ee6bc45b65d3473cc": "https://assets.coingecko.com/coins/images/13422/small/frax_logo.png?1608476506", // crvFRAX (FraxBP)
  "0xa5588f7cdf560811710a2d82d3c9c99769db1dcb": "https://assets.coingecko.com/coins/images/31212/standard/PYUSD_Logo_%282%29.png?1696530039", // FRAXPYUSD pool
  "0x57ab1e0003f623289cd798b1824be09a793e4bec": "https://assets.coingecko.com/coins/images/54836/standard/reusd-icon-black-200px.png?1741970002",
  "0x9bf2b2f57a2968a0e81546ed50cbbbb7c9d6e05e": "https://www.swanusd.com/tokens/swanusd.svg", // SwanUSD (as on the sSwanUSD market)
  "0x3ff361197036ae1d24b939146d8a449a80f8427d": "https://app.monolith.market/invUSD.png", // sinvUSD (as on the sinvUSD market)
};

/** Both pair-token logos for an LP market, or null when not applicable. */
export function getLpPairImages(market: FirmMarket): [string, string] | null {
  const pairs = market.underlying?.pairs;
  if (!market.underlying?.isLP || !pairs || pairs.length < 2) return null;
  const a = LP_PAIR_IMAGES[pairs[0].toLowerCase()];
  const b = LP_PAIR_IMAGES[pairs[1].toLowerCase()];
  return a && b ? [a, b] : null;
}
