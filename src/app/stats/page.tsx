"use client";

import { useEffect, useMemo, useState } from "react";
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
import { MarketsDistribution } from "@/components/stats/markets-distribution";
import { FirmUsersTable } from "@/components/stats/firm-users-table";
import { FeesRevenues } from "@/components/stats/fees-revenues";
import { MonthlyBars } from "@/components/stats/monthly-bars";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import type { JoinedFirmPosition, Replenishment, Liquidation } from "@/hooks/use-firm-stats";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";
import { getRiskLevel, RISK_COLORS } from "@/lib/firm-math";
import type { FirmMarket } from "@/types/firm";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

function AddressLink({ address }: { address: string }) {
  return (
    <a
      href={`https://etherscan.io/address/${address}`}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-xs text-primary hover:underline"
    >
      {shortAddr(address)}
    </a>
  );
}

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
  { key: "markets", label: "Markets" },
  { key: "fees", label: "Fees & Revenues" },
  { key: "positions", label: "Positions" },
  { key: "users", label: "FiRM Users" },
  { key: "spenders", label: "Spenders" },
  { key: "replenishments", label: "Replenishments" },
  { key: "liquidations", label: "Liquidations" },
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
  const [search, setSearch] = useState("");

  // sync the active tab with the URL hash (deep-linkable: /stats#fees etc.)
  useEffect(() => {
    const applyHash = () => {
      const h = window.location.hash.replace("#", "");
      if (TABS.some((t) => t.key === h)) setTab(h as TabKey);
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

  const [marketFilter, setMarketFilter] = useState("all");

  const q = search.trim().toLowerCase();
  const matchUser = (addr: string) => !q || addr.toLowerCase().includes(q);
  const matchMarketAddr = (addr?: string) =>
    marketFilter === "all" || addr?.toLowerCase() === marketFilter.toLowerCase();

  const positionsView = useMemo(
    () => positions.filter((p) => matchUser(p.user) && matchMarketAddr(p.market.address)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [positions, q, marketFilter],
  );
  const spendersView = useMemo(
    () => spenders.filter((s) => matchUser(s.user)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spenders, q],
  );
  const replenishmentsView = useMemo(
    () =>
      replenishments.filter(
        (e) => (matchUser(e.account) || matchUser(e.replenisher)) && matchMarketAddr(e.marketAddress),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [replenishments, q, marketFilter],
  );
  const liquidationsView = useMemo(
    () =>
      liquidations.filter(
        (e) => (matchUser(e.borrower) || matchUser(e.liquidator)) && matchMarketAddr(e.marketAddress),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [liquidations, q, marketFilter],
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
  const showMarketFilter = tab === "positions" || tab === "replenishments" || tab === "liquidations";

  // --- column definitions for the sortable tables --------------------------
  type SpenderRow = (typeof spenders)[number];
  const lookupMarket = (addr: string) => marketByAddress.get(addr.toLowerCase());

  const positionColumns: Column<JoinedFirmPosition>[] = [
    { key: "user", header: "User", cell: (p) => <AddressLink address={p.user} />, sortValue: (p) => p.user },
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
    { key: "user", header: "User", cell: (s) => <AddressLink address={s.user} />, sortValue: (s) => s.user },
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
    { key: "account", header: "Account", cell: (e) => <AddressLink address={e.account} />, sortValue: (e) => e.account },
    { key: "market", header: "Market", cell: (e) => <MarketCell market={lookupMarket(e.marketAddress)} />, sortValue: (e) => lookupMarket(e.marketAddress)?.name ?? "" },
    { key: "deficit", header: "Deficit", cell: (e) => shortenNumber(e.deficit, 4), sortValue: (e) => e.deficit },
    { key: "cost", header: "Cost", cell: (e) => `${shortenNumber(e.replenishmentCost, 2)} DOLA`, sortValue: (e) => e.replenishmentCost },
    { key: "reward", header: "Reward", cell: (e) => `${shortenNumber(e.replenisherReward, 2)} DOLA`, sortValue: (e) => e.replenisherReward },
    { key: "tx", header: "Tx", cell: (e) => <TxLink hash={e.txHash} /> },
  ];

  const liquidationColumns: Column<Liquidation>[] = [
    { key: "date", header: "Date", cell: (e) => new Date(e.timestamp).toLocaleDateString(), sortValue: (e) => e.timestamp },
    { key: "borrower", header: "Borrower", cell: (e) => <AddressLink address={e.borrower} />, sortValue: (e) => e.borrower },
    { key: "liquidator", header: "Liquidator", cell: (e) => <AddressLink address={e.liquidator} />, sortValue: (e) => e.liquidator },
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

      <div className="relative mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onValueChange={(v) => selectTab(v as TabKey)}>
          <TabsList className="h-auto flex-wrap gap-1 bg-muted/60 p-1">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="text-xs">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {tab !== "markets" && tab !== "fees" && (
          <div className="flex items-center gap-2">
            {showMarketFilter && (
              <select
                value={marketFilter}
                onChange={(e) => setMarketFilter(e.target.value)}
                className="h-9 rounded-full border border-input bg-background px-3 text-xs text-foreground outline-none focus:border-primary"
              >
                <option value="all">All markets</option>
                {marketsSorted.map((m) => (
                  <option key={m.address} value={m.address}>
                    {m.name}
                  </option>
                ))}
              </select>
            )}
            <Input
              placeholder="Filter by address…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className={cn("max-w-xs rounded-full font-mono text-xs")}
            />
          </div>
        )}
      </div>

      {tab === "markets" && <MarketsDistribution />}
      {tab === "fees" && <FeesRevenues />}
      {tab === "positions" && (
        <SortableTable
          columns={positionColumns}
          rows={positionsView}
          isLoading={posLoading}
          defaultSort={{ key: "debt", dir: "desc" }}
          maxRows={MAX_ROWS}
        />
      )}
      {tab === "users" && <FirmUsersTable search={search} />}
      {tab === "spenders" && (
        <SortableTable
          columns={spenderColumns}
          rows={spendersView}
          isLoading={holdersLoading}
          defaultSort={{ key: "debt", dir: "desc" }}
          maxRows={MAX_ROWS}
        />
      )}
      {tab === "replenishments" && (
        <div className="space-y-5">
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
          <SortableTable
            columns={replenishmentColumns}
            rows={replenishmentsView}
            isLoading={repLoading}
            defaultSort={{ key: "date", dir: "desc" }}
            maxRows={MAX_ROWS}
            minWidth={760}
          />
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
          <SortableTable
            columns={liquidationColumns}
            rows={liquidationsView}
            isLoading={liqLoading}
            defaultSort={{ key: "date", dir: "desc" }}
            maxRows={MAX_ROWS}
            minWidth={760}
          />
        </div>
      )}

      {tab !== "markets" && tab !== "fees" && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing up to {MAX_ROWS} rows — sort by clicking a column header, or filter to narrow down.
        </p>
      )}
    </div>
  );
}
