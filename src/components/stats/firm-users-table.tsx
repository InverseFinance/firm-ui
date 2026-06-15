"use client";

import { useMemo, useState } from "react";
import { useFirmPositions, useDbrHolders, type JoinedFirmPosition } from "@/hooks/use-firm-stats";
import { AssetIcon } from "@/components/markets/asset-icon";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import { formatDollar, shortenNumber } from "@/lib/format";

const SMALL_SPENDER_DEBT = 1000;
const MAX_ROWS = 100;

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

type FirmUser = {
  user: string;
  invStaked: number;
  dbrBalance: number;
  depletionTimestamp: number | null;
  tvl: number;
  debt: number;
  topMarkets: JoinedFirmPosition[];
};

export function FirmUsersTable({ search }: { search: string }) {
  const { positions, isLoading: posLoading } = useFirmPositions();
  const { holders, isLoading: holdersLoading } = useDbrHolders();
  const [hideSmall, setHideSmall] = useState(true);

  const users = useMemo<FirmUser[]>(() => {
    const holderByUser = new Map(holders.map((h) => [h.user.toLowerCase(), h]));
    const byUser = new Map<string, JoinedFirmPosition[]>();
    for (const p of positions) {
      const key = p.user.toLowerCase();
      const list = byUser.get(key) ?? [];
      list.push(p);
      byUser.set(key, list);
    }
    return [...byUser.entries()].map(([key, userPositions]) => {
      const holder = holderByUser.get(key);
      const tvl = userPositions.reduce((s, p) => s + p.depositsUsd, 0);
      const debt = userPositions.reduce((s, p) => s + p.debt, 0);
      const invStaked = userPositions
        .filter((p) => p.market.isInv)
        .reduce((s, p) => s + p.deposits, 0);
      const dbrBalance = holder?.signedBalance ?? 0;
      const dailyBurn = debt > 0 ? debt / 365 : 0;
      const depletionTimestamp =
        dailyBurn > 0 ? Date.now() + (dbrBalance / dailyBurn) * 86_400_000 : null;
      const topMarkets = [...userPositions]
        .sort((a, b) => b.debt - a.debt || b.depositsUsd - a.depositsUsd)
        .slice(0, 3);
      return { user: userPositions[0].user, invStaked, dbrBalance, depletionTimestamp, tvl, debt, topMarkets };
    });
  }, [positions, holders]);

  const q = search.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      users
        .filter((u) => !q || u.user.toLowerCase().includes(q))
        .filter((u) => !hideSmall || u.debt >= SMALL_SPENDER_DEBT),
    [users, q, hideSmall],
  );

  const columns: Column<FirmUser>[] = [
    {
      key: "user",
      header: "User",
      cell: (u) => (
        <a
          href={`https://etherscan.io/address/${u.user}`}
          target="_blank"
          rel="noreferrer"
          className="font-mono text-xs text-primary hover:underline"
        >
          {shortAddr(u.user)}
        </a>
      ),
      sortValue: (u) => u.user,
    },
    { key: "inv", header: "INV staked", cell: (u) => (u.invStaked > 0 ? shortenNumber(u.invStaked, 2) : "—"), sortValue: (u) => u.invStaked },
    {
      key: "dbr",
      header: "DBR balance",
      cell: (u) => <span className={u.dbrBalance < 0 ? "text-destructive" : undefined}>{shortenNumber(u.dbrBalance, 2)}</span>,
      sortValue: (u) => u.dbrBalance,
    },
    {
      key: "depletion",
      header: "DBR depletion",
      cell: (u) => (u.depletionTimestamp ? new Date(u.depletionTimestamp).toLocaleDateString() : "—"),
      sortValue: (u) => u.depletionTimestamp ?? Infinity,
    },
    { key: "tvl", header: "TVL", cell: (u) => formatDollar(u.tvl, 0), sortValue: (u) => u.tvl },
    { key: "debt", header: "Debt", cell: (u) => (u.debt > 0 ? `${shortenNumber(u.debt, 2)} DOLA` : "—"), sortValue: (u) => u.debt },
    {
      key: "topMarkets",
      header: "Top 3 markets",
      cell: (u) => (
        <span className="flex items-center gap-1.5">
          {u.topMarkets.map((p) => (
            <span key={p.market.address} title={`${p.market.name}: ${shortenNumber(p.debt, 2)} DOLA debt`}>
              <AssetIcon market={p.market} size={20} />
            </span>
          ))}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-3">
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
        <input
          type="checkbox"
          checked={hideSmall}
          onChange={(e) => setHideSmall(e.target.checked)}
          className="size-4 accent-[var(--color-primary)]"
        />
        Hide small spenders (debt under {SMALL_SPENDER_DEBT.toLocaleString()} DOLA)
      </label>

      <SortableTable
        columns={columns}
        rows={filtered}
        isLoading={posLoading || holdersLoading}
        defaultSort={{ key: "debt", dir: "desc" }}
        maxRows={MAX_ROWS}
        minWidth={760}
        emptyText="No users match the filters."
      />
    </div>
  );
}
