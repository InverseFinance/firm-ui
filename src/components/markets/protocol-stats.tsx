"use client";

import { useMemo } from "react";
import { Banknote, CircleDollarSign, DollarSign, HandCoins, Percent, Vault, Zap, type LucideIcon } from "lucide-react";
import { useMarkets, useDbrPrice, useDolaPrice } from "@/hooks/use-markets";
import { useFirmTvl } from "@/hooks/use-firm-stats";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDollar, shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

function Stat({
  label,
  value,
  loading,
  icon: Icon,
  highlight,
}: {
  label: string;
  value: string;
  loading?: boolean;
  icon: LucideIcon;
  highlight?: boolean;
}) {
  return (
    <Card
      className={cn(
        "p-5 transition-colors",
        highlight
          ? "border-primary/40 bg-primary/[0.06] shadow-[0_0_28px_-14px_var(--color-primary)]"
          : "hover:border-primary/25",
      )}
    >
      <div className="flex items-center gap-2 text-xs uppercase tracking-wide text-muted-foreground">
        <span
          className={cn(
            "flex size-6 items-center justify-center rounded-md",
            highlight ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-3.5" />
        </span>
        {label}
      </div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div className={cn("mt-2 text-2xl font-semibold tabular-nums", highlight && "text-primary")}>
          {value}
        </div>
      )}
    </Card>
  );
}

export function ProtocolStats() {
  const { markets, isLoading } = useMarkets();
  const dbr = useDbrPrice();
  const dola = useDolaPrice();
  const { totalTvl, isLoading: tvlLoading } = useFirmTvl();

  const { totalBorrowed } = useMemo(() => {
    return {
      totalBorrowed: markets.reduce((s, m) => s + (m.totalDebt || 0), 0),
    };
  }, [markets]);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
      <Stat
        label="Fixed Borrow Rate"
        value={dbr ? `${(dbr.priceDola * 100).toFixed(2)}%` : "—"}
        loading={!dbr}
        icon={Percent}
        highlight
      />
      <Stat label="FiRM TVL" value={shortenNumber(totalTvl, 2, true)} loading={tvlLoading} icon={DollarSign} />
      <Stat
        label="FiRM Borrows"
        value={`${shortenNumber(totalBorrowed, 2, true)}`}
        loading={isLoading}
        icon={HandCoins}
      />
      <Stat label="DBR Price" value={dbr ? formatDollar(dbr.priceUsd, 4) : "—"} loading={!dbr} icon={Zap} />
      <Stat label="DOLA Price" value={formatDollar(dola, 4)} loading={isLoading} icon={CircleDollarSign} />
    </div>
  );
}
