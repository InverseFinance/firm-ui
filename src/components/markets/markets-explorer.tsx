"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Search, ChevronRight } from "lucide-react";
import { useMarkets } from "@/hooks/use-markets";
import {
  isBtcOrEth,
  isCurveConvex,
  isLpMarket,
  isStableMarket,
} from "@/lib/markets";
import type { FirmMarket } from "@/types/firm";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatPercent, shortenNumber } from "@/lib/format";

type CategoryKey =
  | "all"
  | "leverage"
  | "btceth"
  | "stable"
  | "stableLp"
  | "compounding"
  | "claimable"
  | "crvcvx";

const CATEGORIES: { key: CategoryKey; label: string; match: (m: FirmMarket) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "leverage", label: "Leverage", match: (m) => !m.borrowPaused && !m.isLeverageComingSoon },
  { key: "btceth", label: "BTC / ETH", match: isBtcOrEth },
  { key: "stable", label: "Stablecoins", match: (m) => isStableMarket(m) && !isLpMarket(m) },
  { key: "stableLp", label: "Stable LPs", match: isLpMarket },
  { key: "compounding", label: "Compounding", match: (m) => !m.hasClaimableRewards && m.supplyApy > 0 },
  { key: "claimable", label: "Claimable Yield", match: (m) => !!m.hasClaimableRewards },
  { key: "crvcvx", label: "Curve / Convex", match: isCurveConvex },
];

function HeaderCell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("text-xs font-medium uppercase tracking-wide text-muted-foreground", className)}>
      {children}
    </div>
  );
}

function MarketRow({ market }: { market: FirmMarket }) {
  const apy = market.supplyApy + (market.extraApy || 0);
  return (
    <Link
      href={`/markets/${market.name}`}
      className="grid grid-cols-2 items-center gap-2 rounded-xl border border-border/60 bg-card px-4 py-3.5 transition-colors hover:border-primary/40 hover:bg-accent/40 md:grid-cols-[2fr_1fr_1fr_1fr_1fr_auto]"
    >
      <div className="flex items-center gap-3">
        <AssetIcon market={market} size={36} />
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate font-medium">{market.name}</span>
            {market.isPhasingOut && (
              <Badge variant="muted" className="hidden sm:inline-flex">
                Phasing out
              </Badge>
            )}
            {market.borrowPaused && !market.isPhasingOut && (
              <Badge variant="warning" className="hidden sm:inline-flex">
                Paused
              </Badge>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">{market.badgeInfo}</div>
        </div>
      </div>

      <div className="text-right md:text-left">
        <HeaderCell className="md:hidden">CF</HeaderCell>
        <span className="tabular-nums font-medium">{formatPercent(market.collateralFactor * 100, 0)}</span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.totalDebt, 2, true)}</span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.leftToBorrow, 2, true)}</span>
      </div>

      <div className="hidden text-left md:block">
        <span className={cn("tabular-nums", apy > 0 ? "text-success" : "text-muted-foreground")}>
          {apy > 0 ? formatPercent(apy) : "—"}
        </span>
      </div>

      <ChevronRight className="hidden size-4 text-muted-foreground md:block" />
    </Link>
  );
}

export function MarketsExplorer() {
  const { markets, isLoading } = useMarkets();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryKey>("all");
  const [showPhasingOut, setShowPhasingOut] = useState(false);

  const filtered = useMemo(() => {
    const matcher = CATEGORIES.find((c) => c.key === category)!.match;
    return markets
      .filter((m) => (showPhasingOut ? true : !m.isPhasingOut))
      .filter((m) => m.name.toLowerCase().includes(search.toLowerCase().trim()))
      .filter(matcher)
      .sort((a, b) => b.totalDebt - a.totalDebt);
  }, [markets, search, category, showPhasingOut]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative max-w-xs">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search markets…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={showPhasingOut}
            onChange={(e) => setShowPhasingOut(e.target.checked)}
            className="size-4 accent-[var(--color-primary)]"
          />
          Show phasing-out markets
        </label>
      </div>

      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c.key}
            onClick={() => setCategory(c.key)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
              category === c.key
                ? "border-primary bg-primary/15 text-primary"
                : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1fr_auto] gap-2 px-4 md:grid">
        <HeaderCell>Market</HeaderCell>
        <HeaderCell>Collateral Factor</HeaderCell>
        <HeaderCell>Total Borrowed</HeaderCell>
        <HeaderCell>Available</HeaderCell>
        <HeaderCell>Supply APY</HeaderCell>
        <div />
      </div>

      <div className="space-y-2">
        {isLoading
          ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)
          : filtered.map((m) => <MarketRow key={market_key(m)} market={m} />)}
        {!isLoading && filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            No markets match your filters.
          </div>
        )}
      </div>
    </div>
  );
}

function market_key(m: FirmMarket) {
  return m.address || m.name;
}
