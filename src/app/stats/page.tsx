"use client";

import { useMemo, useState } from "react";
import { useMarkets } from "@/hooks/use-markets";
import {
  useFirmPositions,
  useDbrHolders,
  useReplenishments,
  useLiquidations,
} from "@/hooks/use-firm-stats";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Card } from "@/components/ui/card";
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

function StatCard({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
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
    <div className="overflow-x-auto rounded-xl border border-border/60">
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr className="border-b border-border/60 bg-muted/40">
            {headers.map((h) => (
              <th key={h} className="px-3 py-2.5 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            Array.from({ length: 8 }).map((_, i) => (
              <tr key={i} className="border-b border-border/40">
                <td colSpan={headers.length} className="px-3 py-2.5">
                  <Skeleton className="h-5 w-full" />
                </td>
              </tr>
            ))
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={headers.length} className="px-3 py-10 text-center text-muted-foreground">
                {emptyText}
              </td>
            </tr>
          ) : (
            rows.map((cells, i) => (
              <tr key={i} className="border-b border-border/40 last:border-0 hover:bg-accent/30">
                {cells.map((c, j) => (
                  <td key={j} className="whitespace-nowrap px-3 py-2.5 tabular-nums">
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
  { key: "positions", label: "Positions" },
  { key: "users", label: "DBR Users" },
  { key: "spenders", label: "Spenders" },
  { key: "replenishments", label: "Replenishments" },
  { key: "liquidations", label: "Liquidations" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const MAX_ROWS = 100;

export default function StatsPage() {
  const { markets } = useMarkets();
  const { positions, totals, nbUniqueUsers, isLoading: posLoading } = useFirmPositions();
  const { holders, spenders, dbrHeldByAllUsers, isLoading: holdersLoading } = useDbrHolders();
  const { events: replenishments, isLoading: repLoading } = useReplenishments();
  const { liquidations, isLoading: liqLoading } = useLiquidations();

  const [tab, setTab] = useState<TabKey>("positions");
  const [search, setSearch] = useState("");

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

  const userRows = useMemo(() => {
    return holders
      .filter((h) => matchUser(h.user))
      .sort((a, b) => b.balance - a.balance)
      .slice(0, MAX_ROWS)
      .map((h) => [
        <AddressLink key="u" address={h.user} />,
        shortenNumber(h.balance, 2),
        h.deficit < 0 ? (
          <span key="d" className="text-destructive">
            {shortenNumber(h.deficit, 2)}
          </span>
        ) : (
          "—"
        ),
        h.debt > 0 ? `${shortenNumber(h.debt, 2)} DOLA` : "—",
      ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holders, q]);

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

  const nbBorrowers = useMemo(() => positions.filter((p) => p.debt > 1).length, [positions]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold">FiRM Stats</h1>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <StatCard label="TVL" value={formatDollar(totals.tvl, 0)} loading={posLoading} />
        <StatCard label="Total Debt" value={`${shortenNumber(totals.debt, 2)} DOLA`} loading={posLoading} />
        <StatCard label="Users" value={String(nbUniqueUsers)} loading={posLoading} />
        <StatCard label="Borrowers" value={String(nbBorrowers)} loading={posLoading} />
        <StatCard
          label="DBR held by users"
          value={shortenNumber(dbrHeldByAllUsers, 2)}
          loading={holdersLoading}
        />
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={tab} onValueChange={(v) => setTab(v as TabKey)}>
          <TabsList className="h-auto flex-wrap">
            {TABS.map((t) => (
              <TabsTrigger key={t.key} value={t.key} className="text-xs">
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Input
          placeholder="Filter by address…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={cn("max-w-xs font-mono text-xs")}
        />
      </div>

      {tab === "positions" && (
        <Table
          headers={["User", "Market", "Deposits", "Debt", "Borrow limit", "Liquidatable"]}
          rows={positionRows}
          isLoading={posLoading}
        />
      )}
      {tab === "users" && (
        <Table
          headers={["User", "DBR Balance", "DBR Deficit", "Debt"]}
          rows={userRows}
          isLoading={holdersLoading}
        />
      )}
      {tab === "spenders" && (
        <Table
          headers={["User", "Debt", "DBR Balance", "Monthly burn", "Depletion"]}
          rows={spenderRows}
          isLoading={holdersLoading}
        />
      )}
      {tab === "replenishments" && (
        <Table
          headers={["Date", "Account", "Market", "Deficit", "Cost", "Reward", "Tx"]}
          rows={replenishmentRows}
          isLoading={repLoading}
        />
      )}
      {tab === "liquidations" && (
        <Table
          headers={["Date", "Borrower", "Liquidator", "Market", "Repaid", "Reward", "Tx"]}
          rows={liquidationRows}
          isLoading={liqLoading}
        />
      )}

      <p className="mt-3 text-xs text-muted-foreground">
        Showing up to {MAX_ROWS} rows per table — use the address filter to narrow down.
      </p>
    </div>
  );
}
