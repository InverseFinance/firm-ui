"use client";

import { useMemo, useState } from "react";
import { useFirmPositions, useDbrHolders, type JoinedFirmPosition } from "@/hooks/use-firm-stats";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Skeleton } from "@/components/ui/skeleton";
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
        .filter((u) => !hideSmall || u.debt >= SMALL_SPENDER_DEBT)
        .sort((a, b) => b.debt - a.debt || b.tvl - a.tvl)
        .slice(0, MAX_ROWS),
    [users, q, hideSmall],
  );

  const isLoading = posLoading || holdersLoading;
  const headers = ["User", "INV staked", "DBR balance", "DBR depletion", "TVL", "Debt", "Top 3 markets"];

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

      <div className="overflow-x-auto rounded-2xl border border-border/60 bg-card">
        <table className="w-full min-w-[760px] text-sm">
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
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={headers.length} className="px-4 py-12 text-center text-muted-foreground">
                  No users match the filters.
                </td>
              </tr>
            ) : (
              filtered.map((u) => (
                <tr key={u.user} className="border-b border-border/40 transition-colors last:border-0 hover:bg-primary/[0.04]">
                  <td className="whitespace-nowrap px-4 py-3">
                    <a
                      href={`https://etherscan.io/address/${u.user}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-xs text-primary hover:underline"
                    >
                      {shortAddr(u.user)}
                    </a>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {u.invStaked > 0 ? shortenNumber(u.invStaked, 2) : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    <span className={u.dbrBalance < 0 ? "text-destructive" : undefined}>
                      {shortenNumber(u.dbrBalance, 2)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {u.depletionTimestamp
                      ? new Date(u.depletionTimestamp).toLocaleDateString()
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">{formatDollar(u.tvl, 0)}</td>
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    {u.debt > 0 ? `${shortenNumber(u.debt, 2)} DOLA` : "—"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className="flex items-center gap-1.5">
                      {u.topMarkets.map((p) => (
                        <span key={p.market.address} title={`${p.market.name}: ${shortenNumber(p.debt, 2)} DOLA debt`}>
                          <AssetIcon market={p.market} size={20} />
                        </span>
                      ))}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
