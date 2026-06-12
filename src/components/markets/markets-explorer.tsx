"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { Search, ChevronRight, Flame } from "lucide-react";
import { useMarkets, useDbrPrice } from "@/hooks/use-markets";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useAccountDbr } from "@/hooks/use-account-position";
import {
  isBtcOrEth,
  isCurveConvex,
  isLpMarket,
  isStableMarket,
} from "@/lib/markets";
import {
  calculateNetApy,
  theoreticalMaxLeverage,
  getRiskLevel,
  RISK_COLORS,
} from "@/lib/firm-math";
import type { FirmMarket } from "@/types/firm";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

type CategoryKey =
  | "leverage"
  | "all"
  | "btceth"
  | "stable"
  | "stableLp"
  | "compounding"
  | "claimable"
  | "crvcvx";

const CATEGORIES: { key: CategoryKey; label: string; match: (m: FirmMarket) => boolean }[] = [
  { key: "leverage", label: "Leverage", match: (m) => !m.borrowPaused && !m.isLeverageComingSoon },
  { key: "all", label: "All", match: () => true },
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

function MarketRow({
  market,
  isLeverageView,
  dbrPriceUsd,
}: {
  market: FirmMarket;
  isLeverageView: boolean;
  dbrPriceUsd: number;
}) {
  const apy = market.supplyApy + (market.extraApy || 0);
  const maxLev = theoreticalMaxLeverage(market.collateralFactor);
  const netApy = calculateNetApy(apy, market.collateralFactor, dbrPriceUsd);
  const hasLiquidity = market.leftToBorrow >= 1;
  return (
    <Link
      href={`/markets/${market.name}`}
      className="group grid grid-cols-2 items-center gap-2 rounded-xl border border-border/60 bg-card px-4 py-3.5 transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-[0_0_24px_-14px_var(--color-primary)] md:grid-cols-[2fr_1fr_1fr_1fr_1.2fr_auto]"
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
        <HeaderCell className="md:hidden">{isLeverageView ? "Net-Yield" : "CF"}</HeaderCell>
        {isLeverageView ? (
          <span
            className={cn(
              "tabular-nums font-medium md:hidden",
              netApy > 0 ? "text-success" : "text-foreground",
            )}
          >
            {!hasLiquidity ? "—" : netApy > 0 ? formatPercent(netApy) : `Long up to x${maxLev.toFixed(1)}`}
          </span>
        ) : null}
        <span className={cn("tabular-nums font-medium", isLeverageView && "hidden md:inline")}>
          {formatPercent(market.collateralFactor * 100, 0)}
        </span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.totalDebt, 2)} DOLA</span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.leftToBorrow, 2)} DOLA</span>
      </div>

      <div className="hidden text-left md:block">
        {isLeverageView ? (
          hasLiquidity ? (
            netApy > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-success">
                {formatPercent(netApy)}
                <span className="font-normal text-success/70">@ {maxLev.toFixed(1)}x</span>
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-xs font-medium tabular-nums text-foreground">
                Long up to x{maxLev.toFixed(1)}
              </span>
            )
          ) : (
            <span className="text-muted-foreground">—</span>
          )
        ) : (
          <span className={cn("tabular-nums", apy > 0 ? "text-success" : "text-muted-foreground")}>
            {apy > 0 ? formatPercent(apy) : "—"}
          </span>
        )}
      </div>

      <ChevronRight className="hidden size-4 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary md:block" />
    </Link>
  );
}

/** Connected user's positions, shown above the markets list. */
function MyPositions() {
  const { positions, isConnected, isLoading } = usePortfolio();
  const accountDbr = useAccountDbr();

  if (!isConnected) return null;
  if (isLoading) return <Skeleton className="h-24 w-full rounded-xl" />;
  if (positions.length === 0 && accountDbr.debt <= 0) return null;

  const showDbr = accountDbr.debt > 0;
  const runwayDanger = isFinite(accountDbr.daysLeft) && accountDbr.daysLeft < 30;

  return (
    <div className="space-y-3">
      {showDbr && (
        <Card
          className={cn(
            "space-y-3 p-4",
            runwayDanger
              ? "border-destructive/50"
              : "border-primary/25 shadow-[0_0_24px_-16px_var(--color-primary)]",
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg",
                  runwayDanger ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-primary",
                )}
              >
                <Flame className="size-4" />
              </span>
              DBR runway
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
              <div>
                <div className="text-xs text-muted-foreground">Balance</div>
                <div className="tabular-nums font-medium">{shortenNumber(accountDbr.balance, 2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Monthly burn</div>
                <div className="tabular-nums font-medium">{shortenNumber(accountDbr.monthlyBurn, 2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Runway</div>
                <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
                  {isFinite(accountDbr.daysLeft) ? `${Math.floor(accountDbr.daysLeft)} days` : "∞"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Depletion</div>
                <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
                  {accountDbr.expiryTimestamp
                    ? new Date(accountDbr.expiryTimestamp).toLocaleDateString()
                    : "—"}
                </div>
              </div>
            </div>
          </div>
          {/* runway gauge: full bar = 1 year of DBR */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", runwayDanger ? "bg-destructive" : "bg-primary")}
              style={{
                width: `${Math.min(100, Math.max(2, (accountDbr.daysLeft / 365) * 100)).toFixed(1)}%`,
              }}
            />
          </div>
        </Card>
      )}

      {positions.length > 0 && (
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          My Positions
        </h2>
      )}

      {positions.length > 0 && (
        <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1.2fr_auto] gap-2 px-4 md:grid">
          <HeaderCell>Market</HeaderCell>
          <HeaderCell>Deposits</HeaderCell>
          <HeaderCell>Debt</HeaderCell>
          <HeaderCell>Borrow limit</HeaderCell>
          <HeaderCell>Liq. price</HeaderCell>
          <div />
        </div>
      )}

      <div className="space-y-2">
        {positions.map((p) => {
          const risk = getRiskLevel(p.perc);
          return (
            <Link
              key={p.market.address}
              href={`/markets/${p.market.name}`}
              className="grid grid-cols-2 items-center gap-2 rounded-xl border border-primary/25 bg-primary/[0.04] px-4 py-3.5 transition-colors hover:border-primary/50 md:grid-cols-[2fr_1fr_1fr_1fr_1.2fr_auto]"
            >
              <div className="flex items-center gap-3">
                <AssetIcon market={p.market} size={36} />
                <div className="min-w-0">
                  <span className="truncate font-medium">{p.market.name}</span>
                  <div className="truncate text-xs text-muted-foreground">
                    {p.market.isPhasingOut ? "Phasing out — consider exiting" : p.market.badgeInfo}
                  </div>
                </div>
              </div>
              <div className="text-right md:text-left">
                <HeaderCell className="md:hidden">Deposits</HeaderCell>
                <div className="tabular-nums font-medium">{shortenNumber(p.deposits, 4)}</div>
                <div className="text-xs text-muted-foreground">{formatDollar(p.depositsUsd, 2)}</div>
              </div>
              <div className="hidden md:block">
                <span className="tabular-nums">{shortenNumber(p.debt, 2)} DOLA</span>
              </div>
              <div className="hidden md:block">
                <span className="tabular-nums" style={{ color: RISK_COLORS[risk] }}>
                  {p.debt > 0 ? formatPercent(p.perc, 0) : "—"}
                </span>
              </div>
              <div className="hidden md:block">
                <span className="tabular-nums">
                  {p.liquidationPrice ? formatDollar(p.liquidationPrice, 2) : "—"}
                </span>
              </div>
              <ChevronRight className="hidden size-4 text-muted-foreground md:block" />
            </Link>
          );
        })}
      </div>
    </div>
  );
}

export function MarketsExplorer() {
  const { markets, isLoading } = useMarkets();
  const dbr = useDbrPrice();
  const { isConnected } = useAccount();
  const { positions } = usePortfolio();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryKey>("leverage");

  const dbrPriceUsd = dbr?.priceUsd ?? 0;
  const isLeverageView = category === "leverage";

  const filtered = useMemo(() => {
    const matcher = CATEGORIES.find((c) => c.key === category)!.match;
    // phased-out markets are hidden unless the user has a position in them (> $1)
    const heldPhasedOut = new Set(
      positions.filter((p) => p.depositsUsd > 1).map((p) => p.market.address),
    );
    return markets
      .filter((m) => !m.isPhasingOut || heldPhasedOut.has(m.address))
      .filter((m) => m.name.toLowerCase().includes(search.toLowerCase().trim()))
      .filter(matcher)
      .sort((a, b) =>
        isLeverageView
          ? calculateNetApy(b.supplyApy + (b.extraApy || 0), b.collateralFactor, dbrPriceUsd) -
            calculateNetApy(a.supplyApy + (a.extraApy || 0), a.collateralFactor, dbrPriceUsd)
          : b.totalDebt - a.totalDebt,
      );
  }, [markets, search, category, positions, isLeverageView, dbrPriceUsd]);

  return (
    <div className="space-y-6">
      {isConnected && <MyPositions />}

      <div className="space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            Markets
            {!isLoading && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                {filtered.length}
              </span>
            )}
          </h2>
          <div className="relative max-w-xs">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search markets…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-full pl-9"
            />
          </div>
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

        <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1.2fr_auto] gap-2 px-4 md:grid">
          <HeaderCell>Market</HeaderCell>
          <HeaderCell>Collateral Factor</HeaderCell>
          <HeaderCell>Total Borrowed</HeaderCell>
          <HeaderCell>Available</HeaderCell>
          <HeaderCell>{isLeverageView ? "Net-Yield / Max Long" : "Supply APY"}</HeaderCell>
          <div />
        </div>

        <div className="space-y-2">
          {isLoading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)
            : filtered.map((m) => (
                <MarketRow
                  key={market_key(m)}
                  market={m}
                  isLeverageView={isLeverageView}
                  dbrPriceUsd={dbrPriceUsd}
                />
              ))}
          {!isLoading && filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
              No markets match your filters.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function market_key(m: FirmMarket) {
  return m.address || m.name;
}
