"use client";

import { useMemo } from "react";
import { useMarkets, useDbrPrice } from "@/hooks/use-markets";
import { useFirmTvl, useDolaCirculatingSupply } from "@/hooks/use-firm-stats";
import { Skeleton } from "@/components/ui/skeleton";
import { shortenNumber } from "@/lib/format";

function StatItem({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1 px-4 py-3 text-center sm:px-6">
      {loading ? (
        <Skeleton className="h-7 w-20" />
      ) : (
        <span className="text-2xl font-semibold tabular-nums sm:text-3xl">{value}</span>
      )}
      <span className="text-xs uppercase tracking-wide text-muted-foreground">{label}</span>
    </div>
  );
}

export function LandingStats() {
  const { markets, isLoading } = useMarkets();
  const dbr = useDbrPrice();
  const { totalTvl, isLoading: tvlLoading } = useFirmTvl();
  const { circulatingSupply, isLoading: supplyLoading } = useDolaCirculatingSupply();

  const totalBorrowed = useMemo(
    () => markets.reduce((s, m) => s + (m.totalDebt || 0), 0),
    [markets],
  );

  return (
    <div className="mx-auto grid max-w-3xl grid-cols-2 divide-x divide-y divide-border/60 rounded-2xl border border-border/60 bg-card/60 backdrop-blur sm:grid-cols-4 sm:divide-y-0">
      <StatItem label="Fixed borrow rate" value={dbr ? `${(dbr.priceDola * 100).toFixed(2)}%` : "—"} loading={!dbr} />
      <StatItem label="Total value locked" value={shortenNumber(totalTvl, 2, true)} loading={tvlLoading} />
      <StatItem label="DOLA borrowed" value={shortenNumber(totalBorrowed, 2, true)} loading={isLoading} />
      <StatItem
        label="Battle-tested & lindy"
        value={"+3 years"}
        loading={supplyLoading}
      />
    </div>
  );
}
