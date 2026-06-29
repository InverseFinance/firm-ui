"use client";

// Historical daily rates for the landing "rate race" chart:
//  - variable rate: Aave v3 USDC variable borrow APY (GraphQL, proxied same-origin
//    via /api/aave to dodge CORS). We always pull LAST_YEAR (365 daily points) and
//    slice to the chosen start date client-side.
//  - fixed rate: the Inverse DBR daily price × 100 (price in DOLA ≈ the locked
//    borrow rate a DBR holder pays).
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

export type RateSample = {
  date: string; // YYYY-MM-DD (UTC)
  t: number; // ms timestamp (UTC midnight)
  fixed: number; // DBR-derived fixed rate, percent
  variable: number; // Aave variable borrow APY, percent
};

// Aave v3 mainnet "core" market + USDC underlying (a representative stable borrow).
const AAVE_MARKET = "0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2";
const AAVE_USDC = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";

const AAVE_QUERY = `query BorrowAPYHistory($request: BorrowAPYHistoryRequest!) {
  value: borrowAPYHistory(request: $request) {
    avgRate { value formatted }
    date
  }
}`;

type AaveResponse = {
  data?: { value?: { avgRate: { value: string; formatted: string }; date: string }[] };
};

type DbrHistoResponse = {
  dbrPricesByUtcDates: { utcDate: string; price: number }[];
};

const toUtcDate = (iso: string) => iso.slice(0, 10); // "2026-06-29T00:00:00+00:00" → "2026-06-29"

async function fetchAaveVariable(): Promise<Map<string, number>> {
  const res = await fetch("/api/aave/graphql", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      operationName: "BorrowAPYHistory",
      query: AAVE_QUERY,
      variables: {
        request: { chainId: 1, market: AAVE_MARKET, underlyingToken: AAVE_USDC, window: "LAST_YEAR" },
      },
    }),
  });
  const json = (await res.json()) as AaveResponse;
  const items = json.data?.value ?? [];
  const map = new Map<string, number>();
  for (const it of items) {
    // value is the precise fraction (0.0424); ×100 → percent. formatted is the rounded display.
    const pct = parseFloat(it.avgRate.value) * 100;
    if (!isNaN(pct)) map.set(toUtcDate(it.date), pct);
  }
  return map;
}

async function fetchDbrFixed(): Promise<Map<string, number>> {
  const json = await apiGet<DbrHistoResponse>("/dbr-histo-prices");
  const map = new Map<string, number>();
  for (const p of json.dbrPricesByUtcDates ?? []) {
    if (typeof p.price === "number") map.set(p.utcDate, p.price * 100);
  }
  return map;
}

/**
 * Merged daily fixed-vs-variable series, ascending by date, from `startMs` to now.
 * Joined on the Aave dates (the limiting set); the DBR price for the same UTC day
 * is carried forward when a day is missing.
 */
export function useRateHistory(startMs: number) {
  const query = useQuery({
    queryKey: ["rate-history"],
    queryFn: async (): Promise<RateSample[]> => {
      const [variable, fixed] = await Promise.all([fetchAaveVariable(), fetchDbrFixed()]);
      const dates = [...variable.keys()].sort(); // ascending YYYY-MM-DD
      const out: RateSample[] = [];
      let lastFixed = 0;
      for (const date of dates) {
        lastFixed = fixed.get(date) ?? lastFixed;
        const v = variable.get(date);
        if (lastFixed > 0 && v !== undefined) {
          out.push({ date, t: Date.parse(`${date}T00:00:00Z`), fixed: lastFixed, variable: v });
        }
      }
      return out;
    },
    staleTime: 30 * 60_000, // daily data — refresh sparingly
    refetchOnWindowFocus: false,
  });

  const all = query.data;
  // memoize the slice so its identity is stable across renders (the 3D scene
  // re-initialises whenever `data` changes by reference)
  const data = useMemo(() => (all ?? []).filter((s) => s.t >= startMs), [all, startMs]);
  // earliest date we actually have data for (clamps the calendar's lower bound)
  const minMs = all && all.length ? all[0].t : undefined;

  return { data, minMs, isLoading: query.isLoading, isError: query.isError };
}
