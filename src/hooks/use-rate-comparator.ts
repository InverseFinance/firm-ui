"use client";

// Stablecoin borrow rates across Ethereum's lending protocols, from the Inverse
// API's rate comparator (recomputed upstream every 15 minutes). FiRM's own row
// is re-priced at the live DBR price so it matches the fixed rate quoted across
// the app, and its collaterals are the markets that take new borrows today.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";
import { useDbrPrice, useMarkets } from "@/hooks/use-markets";
import type { FirmMarket } from "@/types/firm";

export type ComparedRate = {
  /** `${project}-${collateral}-${borrowToken}`, unique */
  key: string;
  project: string;
  /** a token symbol, or "Multiple" for a pooled market (see `projectCollaterals`) */
  collateral: string;
  /** the stablecoin borrowed */
  borrowToken: string;
  /** APY, in percent */
  borrowRate: number;
  type: "fixed" | "variable";
  /** the protocol offers looping (leverage) out of the box */
  hasLeverage: boolean;
  link?: string;
  /** the borrowed stablecoin's logo, absolute or relative to inverse.finance */
  image?: string;
};

type RateComparatorResponse = {
  timestamp: number;
  /** what each protocol's pooled ("Multiple") market accepts; FiRM's comes empty */
  projectCollaterals: Record<string, string[]>;
  rates: ComparedRate[];
};

export const FIRM = "FiRM";
export const MULTIPLE = "Multiple";
const DOLA_LOGO = "/assets/v2/dola-small.png";

/** A collateral symbol in comparable form (Fluid reports ETH where the others say WETH). */
export const collateralKey = (symbol: string) => symbol.replace(/^ETH$/i, "WETH").toLowerCase();

/** Whether `rate` lends against `collateral`, directly or as one of its pooled market's collaterals. */
export function acceptsCollateral(
  rate: ComparedRate,
  collateral: string,
  projectCollaterals: Record<string, string[]>,
): boolean {
  const wanted = collateralKey(collateral);
  if (rate.collateral === MULTIPLE) {
    return (projectCollaterals[rate.project] ?? []).some((c) => collateralKey(c) === wanted);
  }
  return collateralKey(rate.collateral) === wanted;
}

/** Markets that take new borrows today. */
export const isBorrowable = (m: FirmMarket) => !m.borrowPaused && !m.isPhasingOut;

export function useRateComparator() {
  const query = useQuery({
    queryKey: ["comparator", "rates"],
    queryFn: () => apiGet<RateComparatorResponse>("/dola/rate-comparator"),
    staleTime: 5 * 60_000,
    refetchInterval: 5 * 60_000,
  });
  const dbr = useDbrPrice();
  const { markets, isLoading: marketsLoading } = useMarkets();

  return useMemo(() => {
    const data = query.data;
    const firmMarkets = markets.filter(isBorrowable).sort((a, b) => a.name.localeCompare(b.name));

    // FiRM collaterals by how much is borrowed against them, so the majors lead
    const debtBySymbol = new Map<string, number>();
    for (const m of firmMarkets) {
      const symbol = m.underlying?.symbol;
      if (symbol) debtBySymbol.set(symbol, (debtBySymbol.get(symbol) ?? 0) + (m.totalDebt || 0));
    }
    const firmCollaterals = [...debtBySymbol.keys()].sort(
      (a, b) => debtBySymbol.get(b)! - debtBySymbol.get(a)!,
    );

    const projectCollaterals: Record<string, string[]> = { [FIRM]: firmCollaterals };
    for (const [project, symbols] of Object.entries(data?.projectCollaterals ?? {})) {
      if (project !== FIRM) projectCollaterals[project] = [...new Set(symbols)];
    }

    const apiFirm = data?.rates.find((r) => r.project === FIRM);
    const firmRate = dbr?.priceDola ? dbr.priceDola * 100 : (apiFirm?.borrowRate ?? 0);
    const firm: ComparedRate | null =
      firmRate > 0
        ? {
            key: apiFirm?.key ?? `${FIRM}-${MULTIPLE}-DOLA`,
            project: FIRM,
            collateral: MULTIPLE,
            borrowToken: "DOLA",
            borrowRate: firmRate,
            type: "fixed",
            hasLeverage: true,
            link: "/markets",
            image: apiFirm?.image ?? DOLA_LOGO,
          }
        : null;
    // a source that failed upstream comes back at 0%
    const variable = (data?.rates ?? []).filter((r) => r.project !== FIRM && r.borrowRate > 0);

    // the collaterals FiRM and at least one other protocol both lend against
    const comparableCollaterals = firmCollaterals.filter((c) =>
      variable.some((r) => acceptsCollateral(r, c, projectCollaterals)),
    );

    return {
      rates: firm ? [firm, ...variable] : variable,
      firmRate,
      firmMarkets,
      projectCollaterals,
      comparableCollaterals,
      timestamp: data?.timestamp,
      isLoading: query.isLoading,
      isMarketsLoading: marketsLoading,
      isError: query.isError,
    };
  }, [query.data, query.isLoading, query.isError, dbr, markets, marketsLoading]);
}
