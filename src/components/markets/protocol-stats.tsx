"use client";

import { useMemo } from "react";
import { useMarkets, useDbrPrice, useDolaPrice } from "@/hooks/use-markets";
import { useFirmTvl } from "@/hooks/use-firm-stats";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDollar, shortenNumber } from "@/lib/format";

function Stat({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <Card className="p-5">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
      )}
    </Card>
  );
}

export function ProtocolStats() {
  const { markets, isLoading } = useMarkets();
  const dbr = useDbrPrice();
  const dola = useDolaPrice();
  const { totalTvl, isLoading: tvlLoading } = useFirmTvl();

  const { totalBorrowed, totalLiquidity, count } = useMemo(() => {
    return {
      totalBorrowed: markets.reduce((s, m) => s + (m.totalDebt || 0), 0),
      totalLiquidity: markets.reduce((s, m) => s + (m.dolaLiquidity || 0), 0),
      count: markets.filter((m) => !m.isPhasingOut).length,
    };
  }, [markets]);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat
        label="Fixed Borrow Rate"
        value={dbr ? `${(dbr.priceUsd * 100).toFixed(2)}%` : "—"}
        loading={!dbr}
      />
      <Stat label="Total Borrowed" value={`${shortenNumber(totalBorrowed, 2)} DOLA`} loading={isLoading} />
      <Stat label="FiRM TVL" value={shortenNumber(totalTvl, 2, true)} loading={tvlLoading} />
      <Stat label="DBR Price" value={dbr ? formatDollar(dbr.priceUsd, 4) : "—"} loading={!dbr} />
      <Stat label="DOLA Price" value={formatDollar(dola, 4)} loading={isLoading} />
    </div>
  );
}
