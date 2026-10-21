"use client";

import { useEffect, useMemo, useState } from "react";
import { getAddress, isAddress } from "viem";
import {
  CircleDollarSign,
  DollarSign,
  Flame,
  Hand,
  HandCoins,
  PaintBucket,
  Skull,
  Target,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { useMarkets } from "@/hooks/use-markets";
import {
  useFirmPositions,
  useDbrHolders,
  useReplenishments,
  useReplenishmentsEvolution,
  useLiquidations,
  useDolaCirculatingSupply,
  useDbrEmissions,
  useDbrIssuance,
  monthlyBuckets,
} from "@/hooks/use-firm-stats";
import { AssetIcon } from "@/components/markets/asset-icon";
import { AccountLink } from "@/components/stats/account-link";
import { MarketsDistribution } from "@/components/stats/markets-distribution";
import { FirmUsersTable } from "@/components/stats/firm-users-table";
import { FeesRevenues } from "@/components/stats/fees-revenues";
import { DolaHolders } from "@/components/stats/dola-holders";
import { MonthlyBars } from "@/components/stats/monthly-bars";
import { MultiSelectFilter, type FilterOption } from "@/components/stats/multi-select-filter";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import type { JoinedFirmPosition, Replenishment, Liquidation } from "@/hooks/use-firm-stats";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, namedAddress, shortenNumber } from "@/lib/format";
import { getRiskLevel, RISK_COLORS } from "@/lib/firm-math";
import { STATS_CATEGORIES, type StatsCategoryKey } from "@/lib/markets";
import type { FirmMarket } from "@/types/firm";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** An address as a filter option: under its known name when there is one. */
function addressOption(address: string): FilterOption {
  const name = namedAddress(address);
  // picks are stored lowercased, so display the checksummed form whatever came in
  const shown = shortAddr(isAddress(address) ? getAddress(address) : address);
  return {
    value: address.toLowerCase(),
    label: name || shown,
    hint: name ? shown : undefined,
    searchText: `${address} ${name}`,
    mono: !name,
  };
}

/** Lets a full address be filtered on even when the table has no row for it yet. */
const pastedAddressOption = (query: string) => (isAddress(query) ? addressOption(query) : null);

const marketOption = (m: FirmMarket): FilterOption => ({
  value: m.address.toLowerCase(),
  label: m.name,
  icon: <AssetIcon market={m} size={14} />,
});

function TxLink({ hash }: { hash: string }) {
  return (
    <a
      href={`https://etherscan.io/tx/${hash}`}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-xs text-primary hover:underline"
    >
      {hash.slice(0, 8)}…
    </a>
  );
}

function StatCard({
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

function MarketCell({ market }: { market?: FirmMarket }) {
  if (!market) return <span className="text-muted-foreground">?</span>;
  return (
    <span className="flex items-center gap-2">
      <AssetIcon market={market} size={20} />
      {market.name}
    </span>
  );
}

const TABS = [
  { key: "markets", label: "Markets & Positions" },
  { key: "fees", label: "Fees & Revenues" },
  { key: "users", label: "FiRM Users" },
  { key: "spenders", label: "Spenders" },
  { key: "replenishments", label: "Replenishments" },
  { key: "liquidations", label: "Liquidations" },
  { key: "dola-holders", label: "DOLA Holders" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const MAX_ROWS = 100;

export default function StatsPage() {
  const { markets } = useMarkets();
  const { positions, totals, isLoading: posLoading } = useFirmPositions();
  const { spenders, isLoading: holdersLoading } = useDbrHolders();
  const { circulatingSupply, isLoading: dolaLoading } = useDolaCirculatingSupply();
  const { events: replenishments, isLoading: repLoading } = useReplenishments();
  const {
    events: replenishmentEvolution,
    totalDaoIncome,
    isLoading: repEvoLoading,
  } = useReplenishmentsEvolution();
  const { liquidations, isLoading: liqLoading } = useLiquidations();
  const { priceUsd: dbrPriceUsd, isLoading: dbrLoading } = useDbrEmissions();
  const { issuance, isLoading: issLoading } = useDbrIssuance();

  // Annualized fees = DBR burned by borrowers (totalDebt DBR/yr); annualized
  // revenue = DBR issued across all sources (issuance.total DBR/yr). Valued at price.
  const annualFeesUsd = totals.debt * dbrPriceUsd;
  const annualRevenueUsd = issuance.total * dbrPriceUsd;

  const [tab, setTab] = useState<TabKey>("markets");
  // picked addresses and markets, lowercased; nothing picked means no filter
  const [addressFilter, setAddressFilter] = useState<string[]>([]);
  const [marketFilter, setMarketFilter] = useState<string[]>([]);

  // sync the active tab with the URL hash (deep-linkable: /stats#fees etc.)
  useEffect(() => {
    const applyHash = () => {
      const h = window.location.hash.replace("#", "");
      // positions had a tab of their own before joining the markets one
      if (h === "positions") setTab("markets");
      else if (TABS.some((t) => t.key === h)) setTab(h as TabKey);
    };
    applyHash();
    window.addEventListener("hashchange", applyHash);
    return () => window.removeEventListener("hashchange", applyHash);
  }, []);

  const selectTab = (k: TabKey) => {
    setTab(k);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `#${k}`);
  };

  const marketByAddress = useMemo(() => {
    const map = new Map<string, FirmMarket>();
    markets.forEach((m) => map.set(m.address.toLowerCase(), m));
    return map;
  }, [markets]);

  // one category for the markets tab's charts and its positions table alike
  const [category, setCategory] = useState<StatsCategoryKey>("all");
  const matchCategory = STATS_CATEGORIES.find((c) => c.key === category)!.match;
  const selectCategory = (key: StatsCategoryKey) => {
    setCategory(key);
    // picked markets the new category leaves out could only empty the table
    const match = STATS_CATEGORIES.find((c) => c.key === key)!.match;
    setMarketFilter((picked) =>
      picked.filter((address) => {
        const m = marketByAddress.get(address);
        return !!m && match(m);
      }),
    );
  };

  // any pick matches: the filters narrow to the union of what's picked
  const matchUser = (addr: string) => !addressFilter.length || addressFilter.includes(addr.toLowerCase());
  const matchMarketAddr = (addr?: string) =>
    !marketFilter.length || (!!addr && marketFilter.includes(addr.toLowerCase()));

  const positionsView = useMemo(
    () =>
      positions.filter(
        (p) => matchUser(p.user) && matchMarketAddr(p.market.address) && matchCategory(p.market),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positions, addressFilter, marketFilter, category],
  );
  const spendersView = useMemo(
    () => spenders.filter((s) => matchUser(s.user)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spenders, addressFilter],
  );
  const replenishmentsView = useMemo(
    () =>
      replenishments.filter(
        (e) => (matchUser(e.account) || matchUser(e.replenisher)) && matchMarketAddr(e.marketAddress),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replenishments, addressFilter, marketFilter],
  );
  const liquidationsView = useMemo(
    () =>
      liquidations.filter(
        (e) => (matchUser(e.borrower) || matchUser(e.liquidator)) && matchMarketAddr(e.marketAddress),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liquidations, addressFilter, marketFilter],
  );

  // monthly replenishment income (DAO DOLA reward), last 12 months
  const replenishmentMonthly = useMemo(
    () =>
      monthlyBuckets(
        replenishmentEvolution,
        (e) => e.timestamp,
        (e) => e.daoDolaReward || 0,
        12,
      ).map((b) => ({ label: b.label, value: b.value })),
    [replenishmentEvolution],
  );

  // liquidations: last-24h stats + monthly repaid-DOLA bars
  const liq24h = useMemo(() => {
    const cutoff = Date.now() - 86_400_000;
    const recent = liquidations.filter((l) => l.timestamp > cutoff);
    return { count: recent.length, repaid: recent.reduce((s, l) => s + l.repaidDebt, 0) };
  }, [liquidations]);

  const liquidationMonthly = useMemo(() => {
    // the liquidations API is capped (~last few months), so drop leading empty
    // months to keep the chart focused on the active range
    const buckets = monthlyBuckets(liquidations, (l) => l.timestamp, (l) => l.repaidDebt || 0, 12);
    const firstNonZero = buckets.findIndex((b) => b.value > 0);
    return (firstNonZero <= 0 ? buckets : buckets.slice(firstNonZero)).map((b) => ({
      label: b.label,
      value: b.value,
    }));
  }, [liquidations]);

  const marketsSorted = useMemo(
    () => [...markets].sort((a, b) => a.name.localeCompare(b.name)),
    [markets],
  );
  const showMarketFilter = tab === "markets" || tab === "replenishments" || tab === "liquidations";
  // the fees charts and the DOLA holders list aren't narrowed by the address/market filters
  const hasTableFilters = tab !== "fees" && tab !== "dola-holders";
  const marketsWithPositions = useMemo(
    () => new Set(positions.map((p) => p.market.address.toLowerCase())),
    [positions],
  );
  // on the markets tab the market filter only offers markets in the chosen
  // category that hold at least one position, the rest would only empty the table
  const marketFilterOptions = useMemo<FilterOption[]>(
    () =>
      (tab === "markets"
        ? marketsSorted.filter(
            (m) => matchCategory(m) && marketsWithPositions.has(m.address.toLowerCase()),
          )
        : marketsSorted
      ).map(marketOption),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, marketsSorted, category, marketsWithPositions],
  );
  // a market picked under another tab keeps its name here even when not offered
  const describeMarket = (value: string) => {
    const m = marketByAddress.get(value);
    return m ? marketOption(m) : null;
  };
  // address suggestions: whoever the current table can show, the biggest first
  // (positions by size, events by how often the address appears)
  const addressFilterOptions = useMemo<FilterOption[]>(() => {
    const weights = new Map<string, { address: string; weight: number }>();
    const add = (address: string | undefined, weight: number) => {
      if (!address) return;
      const key = address.toLowerCase();
      const entry = weights.get(key);
      if (entry) entry.weight += weight;
      else weights.set(key, { address, weight });
    };
    if (tab === "markets" || tab === "users") {
      positions
        .filter((p) => tab === "users" || (matchMarketAddr(p.market.address) && matchCategory(p.market)))
        .forEach((p) => add(p.user, p.debt + p.depositsUsd));
    } else if (tab === "spenders") {
      spenders.forEach((s) => add(s.user, s.debt));
    } else if (tab === "replenishments") {
      replenishments
        .filter((e) => matchMarketAddr(e.marketAddress))
        .forEach((e) => {
          add(e.account, 1);
          add(e.replenisher, 1);
        });
    } else if (tab === "liquidations") {
      liquidations
        .filter((e) => matchMarketAddr(e.marketAddress))
        .forEach((e) => {
          add(e.borrower, 1);
          add(e.liquidator, 1);
        });
    }
    return [...weights.values()].sort((a, b) => b.weight - a.weight).map((e) => addressOption(e.address));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, positions, spenders, replenishments, liquidations, marketFilter, category]);

  // they only narrow the tables, so on the markets tab they sit by the positions
  // table rather than above charts they don't touch
  const tableFilters = (
    <ErrorBoundary name="The filters" variant="inline">
      <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-start">
        {showMarketFilter && (
          <MultiSelectFilter
            className="sm:w-60"
            options={marketFilterOptions}
            selected={marketFilter}
            onChange={setMarketFilter}
            placeholder="Filter by market…"
            noun="markets"
            describe={describeMarket}
          />
        )}
        <MultiSelectFilter
          className="sm:w-72"
          mono
          options={addressFilterOptions}
          selected={addressFilter}
          onChange={setAddressFilter}
          placeholder="Filter by address…"
          noun="addresses"
          customOption={pastedAddressOption}
        />
      </div>
    </ErrorBoundary>
  );

  // --- column definitions for the sortable tables --------------------------
  type SpenderRow = (typeof spenders)[number];
  const lookupMarket = (addr: string) => marketByAddress.get(addr.toLowerCase());

  const positionColumns: Column<JoinedFirmPosition>[] = [
    { key: "user", header: "User", cell: (p) => <AccountLink address={p.user} />, sortValue: (p) => p.user },
    { key: "market", header: "Market", cell: (p) => <MarketCell market={p.market} />, sortValue: (p) => p.market.name },
    {
      key: "deposits",
      header: "Deposits",
      cell: (p) => (
        <span>
          {shortenNumber(p.deposits, 4)}{" "}
          <span className="text-muted-foreground">({formatDollar(p.depositsUsd, 0)})</span>
        </span>
      ),
      sortValue: (p) => p.depositsUsd,
    },
    { key: "debt", header: "Debt", cell: (p) => (p.debt > 0 ? `${shortenNumber(p.debt, 2)} DOLA` : "—"), sortValue: (p) => p.debt },
    {
      key: "bl",
      header: "Borrow limit",
      cell: (p) =>
        p.debt > 0 ? (
          <span style={{ color: RISK_COLORS[getRiskLevel(100 - p.borrowLimitPerc)] }}>
            {formatPercent(p.borrowLimitPerc, 1)}
          </span>
        ) : (
          "—"
        ),
      sortValue: (p) => p.borrowLimitPerc,
    },
    {
      key: "liq",
      header: "Liquidatable",
      cell: (p) =>
        p.liquidatableDebt > 0 ? (
          <span className="text-destructive">{shortenNumber(p.liquidatableDebt, 2)}</span>
        ) : (
          "—"
        ),
      sortValue: (p) => p.liquidatableDebt,
    },
  ];

  const spenderColumns: Column<SpenderRow>[] = [
    { key: "user", header: "User", cell: (s) => <AccountLink address={s.user} />, sortValue: (s) => s.user },
    { key: "debt", header: "Debt", cell: (s) => `${shortenNumber(s.debt, 2)} DOLA`, sortValue: (s) => s.debt },
    { key: "bal", header: "DBR Balance", cell: (s) => shortenNumber(s.signedBalance, 2), sortValue: (s) => s.signedBalance },
    { key: "burn", header: "Monthly burn", cell: (s) => shortenNumber(s.monthlyBurn, 2), sortValue: (s) => s.monthlyBurn },
    {
      key: "depletion",
      header: "Depletion",
      cell: (s) => (s.depletionTimestamp ? new Date(s.depletionTimestamp).toLocaleDateString() : "—"),
      sortValue: (s) => s.depletionTimestamp ?? Infinity,
    },
  ];

  const replenishmentColumns: Column<Replenishment>[] = [
    { key: "date", header: "Date", cell: (e) => new Date(e.timestamp).toLocaleDateString(), sortValue: (e) => e.timestamp },
    { key: "account", header: "Account", cell: (e) => <AccountLink address={e.account} />, sortValue: (e) => e.account },
    { key: "market", header: "Market", cell: (e) => <MarketCell market={lookupMarket(e.marketAddress)} />, sortValue: (e) => lookupMarket(e.marketAddress)?.name ?? "" },
    { key: "deficit", header: "Deficit", cell: (e) => shortenNumber(e.deficit, 4), sortValue: (e) => e.deficit },
    { key: "cost", header: "Cost", cell: (e) => `${shortenNumber(e.replenishmentCost, 2)} DOLA`, sortValue: (e) => e.replenishmentCost },
    { key: "reward", header: "Reward", cell: (e) => `${shortenNumber(e.replenisherReward, 2)} DOLA`, sortValue: (e) => e.replenisherReward },
    { key: "tx", header: "Tx", cell: (e) => <TxLink hash={e.txHash} /> },
  ];

  const liquidationColumns: Column<Liquidation>[] = [
    { key: "date", header: "Date", cell: (e) => new Date(e.timestamp).toLocaleDateString(), sortValue: (e) => e.timestamp },
    { key: "borrower", header: "Borrower", cell: (e) => <AccountLink address={e.borrower} />, sortValue: (e) => e.borrower },
    { key: "liquidator", header: "Liquidator", cell: (e) => <AccountLink address={e.liquidator} />, sortValue: (e) => e.liquidator },
    { key: "market", header: "Market", cell: (e) => <MarketCell market={lookupMarket(e.marketAddress)} />, sortValue: (e) => lookupMarket(e.marketAddress)?.name ?? "" },
    { key: "repaid", header: "Repaid", cell: (e) => `${shortenNumber(e.repaidDebt, 2)} DOLA`, sortValue: (e) => e.repaidDebt },
    { key: "reward", header: "Reward", cell: (e) => `${shortenNumber(e.liquidatorReward, 2)} DOLA`, sortValue: (e) => e.liquidatorReward },
    { key: "tx", header: "Tx", cell: (e) => <TxLink hash={e.txHash} /> },
  ];

  return (
    <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-20 left-1/2 h-72 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-10 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">Protocol Stats</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">FiRM Stats</h1>
        <p className="max-w-2xl text-muted-foreground">
          Live market distribution, positions, users and on-chain events across FiRM.
        </p>
      </section>

      <div className="relative mb-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="FiRM TVL" value={shortenNumber(totals.tvl, 2, true)} loading={posLoading} icon={DollarSign} highlight />
        <StatCard label="FiRM Borrows" value={`${shortenNumber(totals.debt, 2, true)}`} loading={posLoading} icon={HandCoins} />
        <StatCard
          label="Annualized Fees"
          value={formatDollar(annualFeesUsd, 2, true)}
          loading={posLoading || dbrLoading}
          icon={Flame}
        />
        <StatCard
          label="Annualized Revenue"
          value={formatDollar(annualRevenueUsd, 2, true)}
          loading={dbrLoading || issLoading}
          icon={TrendingUp}
        />
        <StatCard
          label="DOLA Circ. Supply"
          value={`${shortenNumber(circulatingSupply, 2)} DOLA`}
          loading={dolaLoading}
          icon={CircleDollarSign}
        />
      </div>

      <div className="relative mb-5 flex flex-col gap-3 xl:flex-row xl:items-start xl:justify-between">
        <Tabs value={tab} onValueChange={(v) => selectTab(v as TabKey)}>
          <TabsList className="h-auto flex-wrap gap-1 bg-muted/60 p-1">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="text-xs">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tab !== "markets" && hasTableFilters && tableFilters}
      </div>

      {tab === "markets" && (
        <div className="space-y-8">
          <ErrorBoundary name="Market distribution">
            <MarketsDistribution category={category} onCategoryChange={selectCategory} />
          </ErrorBoundary>
          <div className="space-y-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground md:pt-2">Positions</h2>
              {tableFilters}
            </div>
            <ErrorBoundary name="Positions" resetKeys={[positionsView]}>
              <SortableTable
                columns={positionColumns}
                rows={positionsView}
                isLoading={posLoading}
                defaultSort={{ key: "debt", dir: "desc" }}
                maxRows={MAX_ROWS}
              />
            </ErrorBoundary>
          </div>
        </div>
      )}
      {tab === "dola-holders" && <DolaHolders />}
      {tab === "fees" && (
        <ErrorBoundary name="Fees & revenues">
          <FeesRevenues />
        </ErrorBoundary>
      )}
      {tab === "users" && (
        <ErrorBoundary name="FiRM users" resetKeys={[addressFilter]}>
          <FirmUsersTable addresses={addressFilter} />
        </ErrorBoundary>
      )}
      {tab === "spenders" && (
        <ErrorBoundary name="Spenders" resetKeys={[spendersView]}>
          <SortableTable
            columns={spenderColumns}
            rows={spendersView}
            isLoading={holdersLoading}
            defaultSort={{ key: "debt", dir: "desc" }}
            maxRows={MAX_ROWS}
          />
        </ErrorBoundary>
      )}
      {tab === "replenishments" && (
        <div className="space-y-5">
          <ErrorBoundary name="Replenishment income">
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <PaintBucket className="size-4" />
                  </span>
                  Replenishment income
                </CardTitle>
                <div className="text-right">
                  <div className="text-xs uppercase tracking-wide text-muted-foreground">Total to DAO</div>
                  <div className="text-lg font-semibold tabular-nums text-success">
                    {repEvoLoading ? "…" : `${shortenNumber(totalDaoIncome, 2)} DOLA`}
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <MonthlyBars
                  data={replenishmentMonthly}
                  isLoading={repEvoLoading}
                  valueFormatter={(v) => `${shortenNumber(v, 1)}`}
                />
              </CardContent>
            </Card>
          </ErrorBoundary>
          <ErrorBoundary name="Replenishments" resetKeys={[replenishmentsView]}>
            <SortableTable
              columns={replenishmentColumns}
              rows={replenishmentsView}
              isLoading={repLoading}
              defaultSort={{ key: "date", dir: "desc" }}
              maxRows={MAX_ROWS}
              minWidth={760}
            />
          </ErrorBoundary>
        </div>
      )}
      {tab === "liquidations" && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <StatCard
              label="Liquidations (24h)"
              value={String(liq24h.count)}
              loading={liqLoading}
              icon={Target}
            />
            <StatCard
              label="DOLA repaid (24h)"
              value={`${shortenNumber(liq24h.repaid, 2)} DOLA`}
              loading={liqLoading}
              icon={Flame}
            />
          </div>
          <ErrorBoundary name="DOLA repaid via liquidations">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
                    <Target className="size-4" />
                  </span>
                  DOLA repaid via liquidations (monthly)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <MonthlyBars
                  data={liquidationMonthly}
                  isLoading={liqLoading}
                  color="var(--color-destructive)"
                  valueFormatter={(v) => `${shortenNumber(v, 1)}`}
                />
              </CardContent>
            </Card>
          </ErrorBoundary>
          <ErrorBoundary name="Liquidations" resetKeys={[liquidationsView]}>
            <SortableTable
              columns={liquidationColumns}
              rows={liquidationsView}
              isLoading={liqLoading}
              defaultSort={{ key: "date", dir: "desc" }}
              maxRows={MAX_ROWS}
              minWidth={760}
            />
          </ErrorBoundary>
        </div>
      )}

      {hasTableFilters && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing up to {MAX_ROWS} rows, sort by clicking a column header, or filter to narrow down.
        </p>
      )}
    </div>
  );
}
