"use client";

// Protocol-wide stats from the Inverse API (positions, DBR holders/spenders,
// replenishments, liquidations) — mirrors the legacy firm/positions +
// transparency/dbr data sources.
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { apiGet } from "@/lib/api";
import { useMarkets } from "@/hooks/use-markets";
import {
  filterPendingTvlDeltas,
  getServerTvlDeltas,
  getTvlDeltas,
  prunePendingTvlDeltas,
  subscribeTvlDeltas,
} from "@/lib/tvl-delta";
import type { FirmMarket } from "@/types/firm";

const STALE = 60_000;

// Append cacheFirst=true to any API path
function withCacheFirst(path: string): string {
  return path.includes("?") ? `${path}&cacheFirst=true` : `${path}?cacheFirst=true`;
}

/**
 * Dual-query pattern: fire a fast cached query (cacheFirst=true) alongside
 * the fresh query.  The backend returns cached data quickly so the UI has
 * something to show while the slower fresh query is still loading.
 */
function useFreshAndCached<T>(
  key: string[],
  path: string,
  opts?: { staleTime?: number; refetchInterval?: number },
) {
  const cached = useQuery({
    queryKey: [...key, "cached"],
    queryFn: () => apiGet<T>(withCacheFirst(path)),
    staleTime: Infinity,
  });
  const fresh = useQuery({
    queryKey: key,
    queryFn: () => apiGet<T>(path),
    staleTime: opts?.staleTime ?? STALE,
    refetchInterval: opts?.refetchInterval,
  });
  return {
    data: fresh.data ?? cached.data,
    isLoading: fresh.isLoading && cached.isLoading,
    isError: fresh.isError && cached.isError,
  };
}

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
  const query = useFreshAndCached<{ nbUniqueUsers: number; positions: RawFirmPosition[]; timestamp: number }>(
    ["firm", "all-positions"],
    "/f2/firm-positions",
    { staleTime: STALE, refetchInterval: 120_000 },
  );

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
  const query = useFreshAndCached<{
    timestamp: number;
    totalDebt: number;
    dbrHeldByAllUsers: number;
    inventory: number;
    activeDbrHolders: DbrHolder[];
  }>(
    ["firm", "dbr-holders"],
    "/f2/dbr-deficits?v2",
    { staleTime: STALE, refetchInterval: 120_000 },
  );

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
    inventoryDays: query.data?.inventory ?? 0,
    isLoading: query.isLoading,
  };
}

/** DOLA circulating supply (the endpoint returns a bare number). */
export function useDolaCirculatingSupply() {
  const query = useFreshAndCached<number>(
    ["firm", "dola-circulating-supply"],
    "/dola/circulating-supply",
    { staleTime: STALE, refetchInterval: 120_000 },
  );
  return { circulatingSupply: query.data ?? 0, isLoading: query.isLoading };
}

export type DolaHolder = {
  /** null for aggregates, e.g. "FiRM markets" */
  address: string | null;
  /** the API's name for the holder, with the " clp" that ends Curve pool labels spelled out */
  label: string | null;
  balance: number;
  supplyPercentage: number;
};

/** The biggest DOLA holders, largest first, and the total supply they're a share of. */
export function useDolaTopHolders() {
  const query = useFreshAndCached<{
    timestamp: number;
    blockHeight: number;
    totalSupply: number;
    holders: DolaHolder[];
  }>(["dola", "top-holders"], "/dola/top-holders", { staleTime: STALE, refetchInterval: 300_000 });

  const holders = useMemo(
    () =>
      (query.data?.holders ?? [])
        .map((h) => ({ ...h, label: h.label?.replace(/ clp$/i, " Curve LP") || null }))
        .sort((a, b) => b.balance - a.balance),
    [query.data],
  );

  return {
    holders,
    totalSupply: query.data?.totalSupply ?? 0,
    timestamp: query.data?.timestamp ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}

export type MarketTvl = { tvl: number; market: { name: string; address: string } };

/**
 * FiRM TVL, with the user's own not-yet-indexed collateral changes added on top.
 *
 * The API recomputes TVL on its own schedule, so a deposit made seconds ago is
 * missing from it and the headline number appears to roll back. Deltas recorded
 * at transaction time (see lib/tvl-delta) cover that window, priced at the
 * current collateral price and dropped as soon as the API's `timestamp` shows it
 * has caught up.
 */
export function useFirmTvl() {
  const query = useFreshAndCached<{ timestamp: number; firmTotalTvl: number; firmTvls: MarketTvl[] }>(
    ["firm", "tvl"],
    "/f2/tvl",
    { staleTime: STALE, refetchInterval: 120_000 },
  );
  const { markets } = useMarkets();
  const stored = useSyncExternalStore(subscribeTvlDeltas, getTvlDeltas, getServerTvlDeltas);
  const apiTimestamp = query.data?.timestamp;

  // reconcile once the API reports a timestamp past a recorded delta
  useEffect(() => {
    prunePendingTvlDeltas(apiTimestamp);
  }, [apiTimestamp, stored]);

  return useMemo(() => {
    const apiTotal = query.data?.firmTotalTvl ?? 0;
    const apiTvls = query.data?.firmTvls ?? [];
    const pending = filterPendingTvlDeltas(stored, apiTimestamp);
    if (!pending.length) {
      return { totalTvl: apiTotal, tvls: apiTvls, isLoading: query.isLoading, isAdjusted: false };
    }

    const priceOf = new Map(markets.map((m) => [m.address.toLowerCase(), m.price]));
    const extraByMarket = new Map<string, number>();
    let extraTotal = 0;
    for (const d of pending) {
      const price = priceOf.get(d.market);
      if (!price) continue; // unknown price — better to under-report than to guess
      const usd = d.units * price;
      extraByMarket.set(d.market, (extraByMarket.get(d.market) ?? 0) + usd);
      extraTotal += usd;
    }
    if (!extraTotal) {
      return { totalTvl: apiTotal, tvls: apiTvls, isLoading: query.isLoading, isAdjusted: false };
    }

    return {
      totalTvl: Math.max(0, apiTotal + extraTotal),
      tvls: apiTvls.map((t) => {
        const extra = extraByMarket.get(t.market.address.toLowerCase());
        return extra ? { ...t, tvl: Math.max(0, t.tvl + extra) } : t;
      }),
      isLoading: query.isLoading,
      isAdjusted: true,
    };
  }, [query.data, query.isLoading, stored, apiTimestamp, markets]);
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
  const query = useFreshAndCached<{ events: Replenishment[] }>(
    ["firm", "replenishments"],
    "/f2/last-dbr-replenishments",
    { staleTime: STALE },
  );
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
  const query = useFreshAndCached<{ liquidations: Liquidation[] }>(
    ["firm", "liquidations"],
    "/transparency/firm-liquidations",
    { staleTime: STALE },
  );
  return { liquidations: query.data?.liquidations ?? [], isLoading: query.isLoading };
}

const ONE_YEAR_SECS = 365 * 24 * 3600;

/**
 * DBR emissions / economics, from /api/dbr (withExtra). Used for the fees &
 * revenue figures: borrowers burn DBR at a rate of `totalDebt` DBR/year, while
 * `yearlyRewardRate` DBR/year is streamed (issued) to INV stakers.
 */
export function useDbrEmissions() {
  const query = useFreshAndCached<{
    totalSupply: number;
    totalDueTokensAccrued: number;
    rewardRate: number;
    priceUsd: number;
    priceDola: number;
    historicalData?: { prices: [number, number][] };
  }>(
    ["firm", "dbr-emissions"],
    "/dbr?v=3&withExtra=true",
    { staleTime: STALE, refetchInterval: 120_000 },
  );
  const d = query.data;
  const rewardRate = d?.rewardRate ?? 0;
  return {
    totalSupply: d?.totalSupply ?? 0,
    totalBurnedToDate: d?.totalDueTokensAccrued ?? 0,
    yearlyIssuance: rewardRate * ONE_YEAR_SECS, // DBR/year streamed to stakers
    priceUsd: d?.priceUsd ?? 0,
    priceHistory: d?.historicalData?.prices ?? [],
    isLoading: query.isLoading,
  };
}

export type ReplenishmentEvolutionEvent = {
  timestamp: number;
  utcDate: string;
  deficit: number;
  daoDolaReward: number; // DAO's DOLA income for this replenishment
  daoFeeAcc: number; // cumulative DAO income
};

/** Daily replenishment-income history (for charting + total DAO income). */
export function useReplenishmentsEvolution() {
  const query = useFreshAndCached<{ events: ReplenishmentEvolutionEvent[] }>(
    ["firm", "replenishments-evolution"],
    "/f2/dbr-replenishments-evolution",
    { staleTime: STALE, refetchInterval: 300_000 },
  );
  const events = query.data?.events ?? [];
  const totalDaoIncome = events.length ? events[events.length - 1].daoFeeAcc : 0;
  return { events, totalDaoIncome, isLoading: query.isLoading };
}

// ---------------------------------------------------------------------------
// DBR issuance breakdown — annualized DBR issued across ALL sources, mirroring
// the legacy transparency/dbr#Issuance total:
//   INV-staker streaming + DSA (sDOLA) + classic DBR auction + jrDOLA + INV buybacks
// ---------------------------------------------------------------------------

export type DbrIssuance = {
  stakers: number;
  dsa: number;
  classicAuction: number;
  jrDola: number;
  invBuyBacks: number;
  total: number;
};

export function useDbrIssuance(): { issuance: DbrIssuance; isLoading: boolean } {
  const emissions = useDbrEmissions();
  const auction = useFreshAndCached<{ yearlyRewardBudget: number; jrDolaYearlyRewardBudget: number }>(
    ["firm", "dbr-auction"],
    "/auctions/dbr",
    { staleTime: STALE, refetchInterval: 300_000 },
  );
  const buybacks = useFreshAndCached<{ dbrRatePerYear: number }>(
    ["firm", "inv-buybacks"],
    "/auctions/inv-buy-backs",
    { staleTime: STALE, refetchInterval: 300_000 },
  );
  const dsa = useFreshAndCached<{ dsaYearlyDbrEarnings: number }>(
    ["firm", "dola-staking"],
    "/dola-staking",
    { staleTime: STALE, refetchInterval: 300_000 },
  );

  const stakers = emissions.yearlyIssuance;
  const classicAuction = auction.data?.yearlyRewardBudget ?? 0;
  const jrDola = auction.data?.jrDolaYearlyRewardBudget ?? 0;
  const invBuyBacks = buybacks.data?.dbrRatePerYear ?? 0;
  const dsaEarnings = dsa.data?.dsaYearlyDbrEarnings ?? 0;

  return {
    issuance: {
      stakers,
      dsa: dsaEarnings,
      classicAuction,
      jrDola,
      invBuyBacks,
      total: stakers + dsaEarnings + classicAuction + jrDola + invBuyBacks,
    },
    isLoading: emissions.isLoading || auction.isLoading || buybacks.isLoading || dsa.isLoading,
  };
}

// step-function: latest value at or before a timestamp, from a sorted-asc array
function valueAtOrBefore(rates: { t: number; v: number }[], ts: number): number {
  let v = 0;
  for (const r of rates) {
    if (r.t <= ts) v = r.v;
    else break;
  }
  return v;
}

export type DbrComboPoint = {
  time: number;
  burn: number; // annualized DBR burn = total DOLA debt
  issuance: number; // annualized DBR issuance (all sources)
  inventory: number; // DBR inventory in days
  dbrPrice: number; // DBR price (USD) at that date
  circSupply: number; // DBR circulating supply
  dailyNetIssuance: number; // (issuance - burn) / 365 — +ve = inflationary
};

/**
 * Daily history of annualized burn (=debt) vs annualized issuance (5 sources,
 * via step functions) and DBR inventory days. Mirrors the legacy combodata.
 */
export function useDbrComboHisto(): { data: DbrComboPoint[]; isLoading: boolean } {
  const debtHisto = useFreshAndCached<{ debts: number[][]; timestamps: number[] }>(
    ["firm", "debt-histo"],
    "/f2/debt-histo?v=1",
    { staleTime: 300_000 },
  );
  const circSupply = useFreshAndCached<{ evolution: { utcDate: string; inventory: number; circSupply: number }[] }>(
    ["firm", "dbr-circ-evolution"],
    "/dbr/circulating-supply-evolution?v=2",
    { staleTime: 300_000 },
  );
  const emissionsData = useDbrEmissions(); // reuses the /api/dbr query (price history)
  const emissions = useFreshAndCached<{ rewardRatesHistory: { rates: { timestamp: number; yearlyRewardRate: number }[] } }>(
    ["firm", "dbr-emissions-evolution"],
    "/transparency/dbr-emissions-evolution?v=2",
    { staleTime: 300_000 },
  );
  const auction = useFreshAndCached<{ historicalRates: { timestamp: number; rate: number }[] }>(
    ["firm", "dbr-auction-histo"],
    "/auctions/dbr",
    { staleTime: 300_000 },
  );
  const buybacks = useFreshAndCached<{ rateUpdates: { timestamp: number; rate: number }[] }>(
    ["firm", "inv-buybacks-histo"],
    "/auctions/inv-buy-backs",
    { staleTime: 300_000 },
  );
  const dsaHisto = useFreshAndCached<{ totalEntries: { timestamp: number; dsaYearlyDbrEarnings: number }[] }>(
    ["firm", "dola-staking-histo"],
    "/dola-staking/history?v=1.0.2",
    { staleTime: 300_000 },
  );

  const data = useMemo<DbrComboPoint[]>(() => {
    const debts = debtHisto.data?.debts ?? [];
    const timestamps = debtHisto.data?.timestamps ?? [];
    if (debts.length === 0) return [];

    const stakerRates = (emissions.data?.rewardRatesHistory?.rates ?? [])
      .map((r) => ({ t: r.timestamp, v: r.yearlyRewardRate }))
      .sort((a, b) => a.t - b.t);
    const auctionRates = (auction.data?.historicalRates ?? [])
      .map((r) => ({ t: r.timestamp, v: r.rate }))
      .sort((a, b) => a.t - b.t);
    const buybackRates = (buybacks.data?.rateUpdates ?? [])
      .map((r) => ({ t: r.timestamp, v: r.rate }))
      .sort((a, b) => a.t - b.t);
    const dsaRates = (dsaHisto.data?.totalEntries ?? [])
      .map((r) => ({ t: r.timestamp, v: r.dsaYearlyDbrEarnings }))
      .sort((a, b) => a.t - b.t);
    const invByDate = new Map<string, number>();
    const circByDate = new Map<string, number>();
    for (const e of circSupply.data?.evolution ?? []) {
      invByDate.set(e.utcDate, e.inventory);
      circByDate.set(e.utcDate, e.circSupply);
    }
    const priceRates = (emissionsData.priceHistory ?? [])
      .map(([t, v]) => ({ t, v }))
      .sort((a, b) => a.t - b.t);

    let lastInv = 0;
    let lastCirc = 0;
    return timestamps
      .map((tsec, i) => {
        const ms = tsec * 1000;
        const burn = (debts[i] ?? []).reduce((a, b) => a + b, 0);
        const issuance =
          valueAtOrBefore(stakerRates, ms) +
          valueAtOrBefore(auctionRates, ms) +
          valueAtOrBefore(buybackRates, ms) +
          valueAtOrBefore(dsaRates, ms);
        const utc = new Date(ms).toISOString().slice(0, 10);
        lastInv = invByDate.get(utc) ?? lastInv;
        lastCirc = circByDate.get(utc) ?? lastCirc;
        const dbrPrice = valueAtOrBefore(priceRates, ms);
        const inventory = Math.min(lastInv, 365);
        return {
          time: ms,
          burn,
          issuance,
          // inventory days are meaningless (astronomically high) when debt is tiny;
          // cap the display at 365d (1y runway) so the meaningful range stays readable
          inventory,
          totalUserDbrBalance: inventory * burn / 365,
          dbrPrice,
          circSupply: lastCirc,
          dailyNetIssuance: (issuance - burn) / 365,
        };
      })
      // drop the dead near-zero-debt bootstrap period
      .filter((d) => !!d.time && d.burn > 100_000);
  }, [debtHisto.data, circSupply.data, emissions.data, auction.data, buybacks.data, dsaHisto.data, emissionsData.priceHistory]);

  return {
    data,
    isLoading:
      debtHisto.isLoading || circSupply.isLoading || emissions.isLoading || auction.isLoading,
  };
}

/** Sum a value by calendar month (UTC), returning the last `months` buckets. */
export function monthlyBuckets<T>(
  items: T[],
  getTimestamp: (t: T) => number,
  getValue: (t: T) => number,
  months = 12,
): { label: string; monthKey: string; value: number }[] {
  const byMonth = new Map<string, number>();
  for (const it of items) {
    const d = new Date(getTimestamp(it));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + getValue(it));
  }
  // build a continuous range ending at the current month
  const now = new Date();
  const out: { label: string; monthKey: string; value: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    const label = d.toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
    out.push({ label, monthKey: key, value: byMonth.get(key) ?? 0 });
  }
  return out;
}
