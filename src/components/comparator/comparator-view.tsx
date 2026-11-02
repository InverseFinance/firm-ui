"use client";

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Columns3,
  EyeOff,
  Lock,
  Scale,
  TrendingDown,
  type LucideIcon,
} from "lucide-react";
import { FixedVsVariable } from "@/components/landing/fixed-vs-variable";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { AssetIcon } from "@/components/markets/asset-icon";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import {
  byProtocolOrder,
  CollateralCell,
  CollateralLabel,
  ProtocolCell,
  ProtocolLogo,
  protocolName,
  RateTypeBadge,
  StablecoinCell,
} from "@/components/comparator/rate-parts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  acceptsCollateral,
  collateralKey,
  FIRM,
  MULTIPLE,
  useRateComparator,
  type ComparedRate,
} from "@/hooks/use-rate-comparator";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FirmMarket } from "@/types/firm";

/** The cheapest variable rate for a collateral FiRM also lends against. */
type BestRate = { collateral: string; market?: FirmMarket; best: ComparedRate };

// FiRM's row is the reference the others are read against
const isFirm = (r: ComparedRate) => r.project === FIRM;
const firmRowClass = (r: ComparedRate) => (isFirm(r) ? "bg-primary/[0.06] hover:bg-primary/[0.09]" : undefined);

/** The collateral the lowest-rate card always reads, whatever the tables are filtered on. */
const SPOTLIGHT_COLLATERAL = "wstETH";

/** Columns that can be switched off; the protocol and its rate always show. */
const OPTIONAL_COLUMNS = [
  { key: "collateral", label: "Collateral" },
  { key: "stablecoin", label: "Stablecoin" },
  { key: "looping", label: "Looping" },
  { key: "type", label: "Rate type" },
];

function updatedAgo(ms: number): string {
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  return `${Math.floor(minutes / 60)}h ago`;
}

const cheapest = (rates: ComparedRate[]) => rates.reduce((a, b) => (b.borrowRate < a.borrowRate ? b : a));

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function Tile({
  label,
  value,
  sub,
  loading,
  icon: Icon,
  highlight,
}: {
  label: React.ReactNode;
  value: string;
  sub?: React.ReactNode;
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
        <span>{label}</span>
      </div>
      {loading ? (
        <>
          <Skeleton className="mt-2 h-7 w-24" />
          <Skeleton className="mt-2 h-4 w-32" />
        </>
      ) : (
        <>
          <div className={cn("mt-2 text-2xl font-semibold tabular-nums", highlight && "text-primary")}>{value}</div>
          {sub && <div className="mt-1 truncate text-xs text-muted-foreground">{sub}</div>}
        </>
      )}
    </Card>
  );
}

function Chip({
  active,
  onClick,
  icon,
  children,
}: {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary/15 text-primary"
          : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
      )}
    >
      {icon}
      {children}
    </button>
  );
}

function FilterRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
      <span className="shrink-0 pt-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:w-32">
        {label}
      </span>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}

function SectionHeader({
  title,
  description,
  children,
}: {
  title: string;
  description: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <p className="max-w-3xl text-sm text-muted-foreground">{description}</p>
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  );
}

/** How FiRM's fixed rate sits against a variable one: "lower" is in FiRM's favor. */
function Versus({ firmRate, rate }: { firmRate: number; rate: number }) {
  const gap = rate - firmRate;
  if (Math.abs(gap) < 0.005) return <span className="text-muted-foreground">Same rate</span>;
  return gap > 0 ? (
    <Badge variant="success">{formatPercent(gap)} lower</Badge>
  ) : (
    <Badge variant="muted">{formatPercent(-gap)} higher</Badge>
  );
}

export function ComparatorView() {
  const {
    rates,
    firmRate,
    firmMarkets,
    projectCollaterals,
    comparableCollaterals,
    timestamp,
    isLoading,
    isMarketsLoading,
    isError,
  } = useRateComparator();

  const [collateral, setCollateral] = useState<string | null>(null);
  // protocols left out of the comparison, and single rates hidden from it
  const [excluded, setExcluded] = useState<string[]>([]);
  const [hiddenRates, setHiddenRates] = useState<string[]>([]);
  const [hiddenColumns, setHiddenColumns] = useState<string[]>([]);

  // a pick the data no longer offers stops filtering instead of emptying the page
  const activeCollateral = collateral && comparableCollaterals.includes(collateral) ? collateral : null;

  const marketBySymbol = useMemo(() => {
    const map = new Map<string, FirmMarket>();
    for (const m of firmMarkets) {
      const key = m.underlying?.symbol && collateralKey(m.underlying.symbol);
      if (key && !map.has(key)) map.set(key, m);
    }
    return map;
  }, [firmMarkets]);
  const marketFor = useCallback((symbol: string) => marketBySymbol.get(collateralKey(symbol)), [marketBySymbol]);

  const protocols = useMemo(
    () => [...new Set(rates.filter((r) => !isFirm(r)).map((r) => r.project))].sort(byProtocolOrder),
    [rates],
  );

  // the rates the protocol picks and hidden rates leave in, then those the collateral filter keeps
  const compared = useMemo(
    () => rates.filter((r) => isFirm(r) || (!excluded.includes(r.project) && !hiddenRates.includes(r.key))),
    [rates, excluded, hiddenRates],
  );
  const shown = useMemo(
    () =>
      activeCollateral ? compared.filter((r) => acceptsCollateral(r, activeCollateral, projectCollaterals)) : compared,
    [compared, activeCollateral, projectCollaterals],
  );
  const variable = useMemo(() => shown.filter((r) => !isFirm(r)), [shown]);

  const summary = useMemo(() => {
    const spotlight = compared.filter((r) => acceptsCollateral(r, SPOTLIGHT_COLLATERAL, projectCollaterals));
    return {
      count: variable.length,
      median: median(variable.map((r) => r.borrowRate)),
      // FiRM counts too, once another protocol's rate is there to compare with
      lowest: spotlight.some((r) => !isFirm(r)) ? cheapest(spotlight) : null,
      above: variable.filter((r) => r.borrowRate > firmRate).length,
    };
  }, [variable, compared, projectCollaterals, firmRate]);

  const bestRates = useMemo<BestRate[]>(
    () =>
      comparableCollaterals
        .filter((c) => !activeCollateral || c === activeCollateral)
        .flatMap((c) => {
          const candidates = variable.filter((r) => acceptsCollateral(r, c, projectCollaterals));
          return candidates.length ? [{ collateral: c, market: marketFor(c), best: cheapest(candidates) }] : [];
        }),
    [comparableCollaterals, activeCollateral, variable, projectCollaterals, marketFor],
  );

  const toggleProtocol = (project: string) =>
    setExcluded((prev) => (prev.includes(project) ? prev.filter((p) => p !== project) : [...prev, project]));

  const rateColumns = useMemo<Column<ComparedRate>[]>(() => {
    const columns: Column<ComparedRate>[] = [
      {
        key: "protocol",
        header: "Protocol",
        cell: (r) => <ProtocolCell rate={r} />,
        sortValue: (r) => protocolName(r.project),
      },
      {
        key: "collateral",
        header: "Collateral",
        cell: (r) => (
          <CollateralCell
            rate={r}
            accepted={projectCollaterals[r.project] ?? []}
            filter={activeCollateral}
            marketFor={marketFor}
          />
        ),
        sortValue: (r) => (r.collateral === MULTIPLE && activeCollateral ? activeCollateral : r.collateral),
      },
      {
        key: "apy",
        header: "Borrow APY",
        cell: (r) => (
          <span className={cn("font-semibold", isFirm(r) && "text-primary")}>{formatPercent(r.borrowRate)}</span>
        ),
        sortValue: (r) => r.borrowRate,
        align: "right",
      },
      {
        key: "stablecoin",
        header: "Stablecoin",
        cell: (r) => <StablecoinCell rate={r} />,
        sortValue: (r) => r.borrowToken,
      },
      {
        key: "looping",
        header: "Looping",
        hint: "Whether the protocol has looping built in: borrowing to buy more collateral and depositing it, in a single transaction.",
        cell: (r) =>
          r.hasLeverage ? (
            <span className="font-medium text-success">Yes</span>
          ) : (
            <span className="text-muted-foreground">No</span>
          ),
        sortValue: (r) => (r.hasLeverage ? 1 : 0),
      },
      {
        key: "type",
        header: "Rate type",
        hint: "Fixed: holding DBR locks in what your loan costs. Variable: the rate follows the pool's utilization and can change at any moment.",
        cell: (r) => <RateTypeBadge type={r.type} />,
        sortValue: (r) => r.type,
      },
      {
        key: "hide",
        header: "",
        cell: (r) =>
          isFirm(r) ? null : (
            <button
              type="button"
              onClick={() => setHiddenRates((prev) => [...prev, r.key])}
              aria-label={`Hide the ${protocolName(r.project)} ${r.collateral === MULTIPLE ? "" : `${r.collateral} `}${r.borrowToken} rate`}
              title="Hide this rate"
              className="rounded-md p-1 text-muted-foreground/50 transition-colors hover:bg-accent hover:text-foreground"
            >
              <EyeOff className="size-3.5" />
            </button>
          ),
        align: "right",
        className: "w-px pl-0",
      },
    ];
    return columns.filter((c) => !hiddenColumns.includes(c.key));
  }, [projectCollaterals, activeCollateral, marketFor, hiddenColumns]);

  const bestColumns = useMemo<Column<BestRate>[]>(
    () => [
      {
        key: "collateral",
        header: "Collateral",
        cell: (b) =>
          b.market ? (
            <Link href={`/markets/${b.market.name}`} className="font-medium hover:text-primary">
              <CollateralLabel symbol={b.collateral} market={b.market} />
            </Link>
          ) : (
            <CollateralLabel symbol={b.collateral} />
          ),
        sortValue: (b) => b.collateral,
      },
      {
        key: "firm",
        header: "FiRM fixed",
        cell: (b) => (
          <span className={cn("font-semibold", firmRate <= b.best.borrowRate && "text-success")}>
            {formatPercent(firmRate)}
          </span>
        ),
        align: "right",
      },
      {
        key: "best",
        header: "Lowest variable",
        cell: (b) => (
          <span className={cn("font-semibold", b.best.borrowRate < firmRate && "text-success")}>
            {formatPercent(b.best.borrowRate)}
          </span>
        ),
        sortValue: (b) => b.best.borrowRate,
        align: "right",
      },
      {
        key: "where",
        header: "Offered by",
        cell: (b) => (
          <span className="flex items-center gap-3">
            <ProtocolCell rate={b.best} />
            <span className="text-muted-foreground">{b.best.borrowToken}</span>
          </span>
        ),
        sortValue: (b) => protocolName(b.best.project),
      },
      {
        key: "versus",
        header: "FiRM vs. lowest",
        cell: (b) => <Versus firmRate={firmRate} rate={b.best.borrowRate} />,
        sortValue: (b) => firmRate - b.best.borrowRate,
      },
    ],
    [firmRate],
  );

  return (
    <TooltipProvider delayDuration={200}>
      <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
        {/* decorative glow */}
        <div
          aria-hidden
          className="pointer-events-none absolute -top-20 left-1/2 h-72 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
        />

        <section className="relative mb-8 space-y-3">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Rate Comparator</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
            Rethink the way you{" "}
            <span className="bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--color-primary)_55%,white)] bg-clip-text text-transparent">
              borrow
            </span>
          </h1>
          <p className="max-w-3xl text-muted-foreground sm:text-lg">
            FiRM&apos;s fixed rate next to the variable stablecoin borrow rates of Ethereum&apos;s major lending
            protocols. Variable rates follow demand and can jump at any time; on FiRM, the rate you lock with DBR
            stays put.
          </p>
          <p className="text-xs text-muted-foreground">
            Rates refresh every 15 minutes{timestamp ? `, last ${updatedAgo(timestamp)}` : ""} ·{" "}
            <Link href="/faq" className="text-primary hover:underline">
              How FiRM&apos;s fixed rate works
            </Link>
          </p>
        </section>

        <ErrorBoundary name="Filters" variant="inline">
          <Card className="relative mb-6 space-y-3 p-4 sm:p-5">
            <FilterRow label="Collateral">
              {isMarketsLoading && !comparableCollaterals.length ? (
                <Skeleton className="h-8 w-72 rounded-full" />
              ) : (
                <>
                  <Chip active={!activeCollateral} onClick={() => setCollateral(null)}>
                    All
                  </Chip>
                  {comparableCollaterals.map((c) => {
                    const market = marketFor(c);
                    return (
                      <Chip
                        key={c}
                        active={activeCollateral === c}
                        onClick={() => setCollateral(activeCollateral === c ? null : c)}
                        icon={market && <AssetIcon market={market} size={14} />}
                      >
                        {c}
                      </Chip>
                    );
                  })}
                </>
              )}
            </FilterRow>
            <FilterRow label="Compare with">
              {isLoading ? (
                <Skeleton className="h-8 w-80 rounded-full" />
              ) : !protocols.length ? (
                <span className="pt-1.5 text-xs text-muted-foreground">Unavailable right now</span>
              ) : (
                protocols.map((p) => (
                  <Chip
                    key={p}
                    active={!excluded.includes(p)}
                    onClick={() => toggleProtocol(p)}
                    icon={<ProtocolLogo project={p} size={14} />}
                  >
                    {protocolName(p)}
                  </Chip>
                ))
              )}
            </FilterRow>
          </Card>
        </ErrorBoundary>

        <ErrorBoundary name="Rate summary" variant="inline">
          <div className="relative mb-10 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile
              label="FiRM fixed rate"
              value={firmRate > 0 ? formatPercent(firmRate) : "—"}
              sub="The same on every market"
              loading={!firmRate && isLoading}
              icon={Lock}
              highlight
            />
            <Tile
              label="Median variable rate"
              value={summary.median === null ? "—" : formatPercent(summary.median)}
              sub={summary.count ? `Across ${summary.count} variable rates` : "No variable rate to compare"}
              loading={isLoading}
              icon={Activity}
            />
            <Tile
              label={
                <>
                  Lowest rate for{" "}
                  <span className="normal-case">{SPOTLIGHT_COLLATERAL}</span>
                </>
              }
              value={summary.lowest ? formatPercent(summary.lowest.borrowRate) : "—"}
              sub={summary.lowest && `${protocolName(summary.lowest.project)} · ${summary.lowest.borrowToken}`}
              loading={isLoading}
              icon={TrendingDown}
            />
            <Tile
              label="Above FiRM's rate"
              value={summary.count && firmRate > 0 ? `${summary.above} of ${summary.count}` : "—"}
              sub="Variable rates costing more today"
              loading={isLoading}
              icon={Scale}
            />
          </div>
        </ErrorBoundary>

        <section className="relative mb-12">
          <SectionHeader
            title="Stablecoin borrow rates"
            description="FiRM against the major DeFi lending protocols. Hide a rate with its eye icon, or pick the columns you want."
          >
            {hiddenRates.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setHiddenRates([])}>
                Show {hiddenRates.length} hidden
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm">
                  <Columns3 />
                  Columns
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuLabel>Show columns</DropdownMenuLabel>
                {OPTIONAL_COLUMNS.map((c) => (
                  <DropdownMenuCheckboxItem
                    key={c.key}
                    checked={!hiddenColumns.includes(c.key)}
                    // stay open to toggle several
                    onSelect={(e) => e.preventDefault()}
                    onCheckedChange={(on) =>
                      setHiddenColumns((prev) => (on ? prev.filter((k) => k !== c.key) : [...prev, c.key]))
                    }
                  >
                    {c.label}
                  </DropdownMenuCheckboxItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SectionHeader>
          {isError && !isLoading && (
            <p className="mb-3 flex items-center gap-2 rounded-xl border border-warning/30 bg-warning/10 px-4 py-2.5 text-sm text-warning">
              <AlertTriangle className="size-4 shrink-0" />
              The other protocols&apos; rates couldn&apos;t be loaded right now. They&apos;ll refresh on their own.
            </p>
          )}
          <ErrorBoundary name="Borrow rates" resetKeys={[shown, rateColumns]}>
            <SortableTable
              columns={rateColumns}
              rows={shown}
              isLoading={isLoading}
              emptyText="No rate matches these filters."
              defaultSort={{ key: "apy", dir: "asc" }}
              minWidth={760}
              pinned={isFirm}
              rowClassName={firmRowClass}
            />
          </ErrorBoundary>
        </section>

        <section className="relative mb-12">
          <SectionHeader
            title="FiRM vs. the lowest variable rate"
            description="For each collateral FiRM shares with the protocols compared, the cheapest variable rate on offer today, next to FiRM's fixed rate."
          />
          <ErrorBoundary name="Rates by collateral" resetKeys={[bestRates, firmRate]}>
            <SortableTable
              columns={bestColumns}
              rows={bestRates}
              isLoading={isLoading || (isMarketsLoading && !comparableCollaterals.length)}
              emptyText={
                !protocols.length
                  ? "The variable rates couldn't be loaded right now."
                  : excluded.length === protocols.length
                    ? "Pick at least one protocol to compare with."
                    : "No variable rate to compare with these filters."
              }
              defaultSort={{ key: "best", dir: "asc" }}
              minWidth={700}
            />
          </ErrorBoundary>
        </section>

        <section className="relative">
          <SectionHeader
            title="Borrow on FiRM"
            description={`Every FiRM market lends DOLA at the same fixed rate${
              firmRate > 0 ? ` of ${formatPercent(firmRate)}` : ""
            }. Pick your collateral.`}
          >
            <Button asChild variant="outline" size="sm">
              <Link href="/markets">
                All markets
                <ArrowRight />
              </Link>
            </Button>
          </SectionHeader>
          <ErrorBoundary name="FiRM markets">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {isMarketsLoading && !firmMarkets.length
                ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-12 rounded-xl" />)
                : firmMarkets.map((m) => (
                    <Link
                      key={m.address}
                      href={`/markets/${m.name}`}
                      className="group flex items-center gap-2.5 rounded-xl border border-border/60 bg-card px-3 py-2.5 text-sm font-medium transition-colors hover:border-primary/40 hover:text-primary"
                    >
                      <AssetIcon market={m} size={24} />
                      <span className="truncate">{m.name}</span>
                      <ArrowRight className="ml-auto size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
                    </Link>
                  ))}
            </div>
          </ErrorBoundary>
        </section>
      </div>

      <ErrorBoundary name="Rate history">
        <FixedVsVariable />
      </ErrorBoundary>
    </TooltipProvider>
  );
}
