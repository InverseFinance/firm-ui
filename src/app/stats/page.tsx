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

function Table({
  headers,
  rows,
  isLoading,
  emptyText = "No data.",
}: {
  headers: string[];
  rows: React.ReactNode[][];
  isLoading: boolean;
  emptyText?: string;
}) {
  return (
    <div className="relative overflow-x-auto rounded-2xl border border-border/60 bg-card">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border/60 bg-muted/50">
            {headers.map((h) => (
              <th key={h} className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            Array.from({ length: 8 }).map((_, i) => (
              <tr key={i} className="border-b border-border/40">
                <td colSpan={headers.length} className="px-4 py-3">
                  <Skeleton className="h-5 w-full" />
                </td>
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-4 py-12 text-center text-muted-foreground">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((cells, i) => (
              <tr key={i} className="border-b border-border/40 transition-colors last:border-0 hover:bg-primary/[0.04]">
                {cells.map((c, j) => (
                  <td key={j} className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {c}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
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

  const q = search.trim().toLowerCase();
  const matchUser = (addr: string) => !q || addr.toLowerCase().includes(q);

  const positionRows = useMemo(() => {
    return positions
      .filter((p) => matchUser(p.user))
      .sort((a, b) => b.debt - a.debt || b.depositsUsd - a.depositsUsd)
      .slice(0, MAX_ROWS)
      .map((p) => {
        const risk = getRiskLevel(100 - p.borrowLimitPerc);
        return [
          <AddressLink key="u" address={p.user} />,
          <MarketCell key="m" market={p.market} />,
          <span key="d">
            {shortenNumber(p.deposits, 4)}{" "}
            <span className="text-muted-foreground">({formatDollar(p.depositsUsd, 0)})</span>
          </span>,
          p.debt > 0 ? `${shortenNumber(p.debt, 2)} DOLA` : "—",
          p.debt > 0 ? (
            <span key="bl" style={{ color: RISK_COLORS[risk] }}>
              {formatPercent(p.borrowLimitPerc, 1)}
            </span>
          ) : (
            "—"
          ),
          p.liquidatableDebt > 0 ? (
            <span key="lq" className="text-destructive">
              {shortenNumber(p.liquidatableDebt, 2)}
            </span>
          ) : (
            "—"
          ),
        ];
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [positions, q]);

  const spenderRows = useMemo(() => {
    return spenders
      .filter((s) => matchUser(s.user))
      .sort((a, b) => b.debt - a.debt)
      .slice(0, MAX_ROWS)
      .map((s) => [
        <AddressLink key="u" address={s.user} />,
        `${shortenNumber(s.debt, 2)} DOLA`,
        shortenNumber(s.signedBalance, 2),
        shortenNumber(s.monthlyBurn, 2),
        s.depletionTimestamp ? new Date(s.depletionTimestamp).toLocaleDateString() : "—",
      ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spenders, q]);

  const replenishmentRows = useMemo(() => {
    return replenishments
      .filter((e) => matchUser(e.account) || matchUser(e.replenisher))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_ROWS)
      .map((e) => [
        new Date(e.timestamp).toLocaleDateString(),
        <AddressLink key="a" address={e.account} />,
        <MarketCell key="m" market={marketByAddress.get(e.marketAddress.toLowerCase())} />,
        shortenNumber(e.deficit, 4),
        `${shortenNumber(e.replenishmentCost, 2)} DOLA`,
        `${shortenNumber(e.replenisherReward, 4)} DOLA`,
        <TxLink key="t" hash={e.txHash} />,
      ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replenishments, q, marketByAddress]);

  const liquidationRows = useMemo(() => {
    return liquidations
      .filter((e) => matchUser(e.borrower) || matchUser(e.liquidator))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_ROWS)
      .map((e) => [
        new Date(e.timestamp).toLocaleDateString(),
        <AddressLink key="b" address={e.borrower} />,
        <AddressLink key="l" address={e.liquidator} />,
        <MarketCell key="m" market={marketByAddress.get(e.marketAddress.toLowerCase())} />,
        `${shortenNumber(e.repaidDebt, 2)} DOLA`,
        formatDollar(e.liquidatorReward, 2),
        <TxLink key="t" hash={e.txHash} />,
      ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liquidations, q, marketByAddress]);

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
          Live market distribution, positions, DBR users and on-chain events across FiRM.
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
          <Input
            placeholder="Filter by address…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cn("max-w-xs rounded-full font-mono text-xs")}
          />
        )}
      </div>

      {tab === "markets" && <MarketsDistribution />}
      {tab === "fees" && <FeesRevenues />}
      {tab === "positions" && (
        <Table
          headers={["User", "Market", "Deposits", "Debt", "Borrow limit", "Liquidatable"]}
          rows={positionRows}
          isLoading={posLoading}
        />
      )}
      {tab === "users" && <FirmUsersTable search={search} />}
      {tab === "spenders" && (
        <Table
          headers={["User", "Debt", "DBR Balance", "Monthly burn", "Depletion"]}
          rows={spenderRows}
          isLoading={holdersLoading}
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
          <Table
            headers={["Date", "Account", "Market", "Deficit", "Cost", "Reward", "Tx"]}
            rows={replenishmentRows}
            isLoading={repLoading}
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
          <Table
            headers={["Date", "Borrower", "Liquidator", "Market", "Repaid", "Reward", "Tx"]}
            rows={liquidationRows}
            isLoading={liqLoading}
          />
        </div>
      )}

      {tab !== "markets" && tab !== "fees" && (
        <p className="mt-3 text-xs text-muted-foreground">
          Showing up to {MAX_ROWS} rows per table — use the address filter to narrow down.
        </p>
      )}
    </div>
  );
}
