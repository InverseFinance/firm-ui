"use client";

// The jrDOLA holder list: balance, any queued withdrawal, and where that
// withdrawal sits in the queue → exit-window cycle.
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import {
  useJdolaStaking,
  useJrDolaStakers,
  type JrDolaStakerPosition,
  type JrDolaWithdrawStatus,
} from "@/hooks/use-jdola";
import { formatDateTime, formatPercent, shortAddress, shortenNumber } from "@/lib/format";

type StatusMeta = {
  label: string;
  variant: React.ComponentProps<typeof Badge>["variant"];
  title: string;
};

const STATUS: Record<JrDolaWithdrawStatus, StatusMeta> = {
  none: { label: "None", variant: "muted", title: "No withdrawal queued" },
  queued: {
    label: "Queued",
    variant: "default",
    title: "Queued — waiting for the exit window to open",
  },
  active: {
    label: "Exit open",
    variant: "success",
    title: "Inside the exit window — the withdrawal can be completed now",
  },
  expired: {
    label: "Expired",
    variant: "warning",
    title: "The exit window closed before the withdrawal was completed",
  },
};

const isEmpty = (p: JrDolaStakerPosition) => p.balance <= 0 && p.withdrawAmount <= 0;

/** Two-line amount cell: jrDOLA on top, its DOLA value underneath. */
function Amount({ jrDola, dola }: { jrDola: number; dola: number }) {
  if (!(jrDola > 0)) return <span className="text-muted-foreground">—</span>;
  return (
    <div className="leading-tight">
      <div>{shortenNumber(jrDola, 2)} jrDOLA</div>
      <div className="text-xs text-muted-foreground">{shortenNumber(dola, 2)} DOLA</div>
    </div>
  );
}

const columns: Column<JrDolaStakerPosition>[] = [
  {
    key: "account",
    header: "Staker",
    cell: (p) => (
      <a
        href={`https://etherscan.io/address/${p.account}`}
        target="_blank"
        rel="noreferrer"
        title={p.account}
        className="font-mono text-xs text-primary hover:underline"
      >
        {shortAddress(p.account)}
      </a>
    ),
    sortValue: (p) => p.account.toLowerCase(),
  },
  {
    key: "balance",
    header: "Balance",
    align: "right",
    cell: (p) => <Amount jrDola={p.balance} dola={p.balanceInDola} />,
    sortValue: (p) => p.balance,
  },
  {
    key: "withdrawing",
    header: "Withdrawing",
    align: "right",
    cell: (p) => <Amount jrDola={p.withdrawAmount} dola={p.withdrawAmountDola} />,
    sortValue: (p) => p.withdrawAmount,
  },
  {
    key: "status",
    header: "Withdraw status",
    cell: (p) => {
      const s = STATUS[p.withdrawStatus] ?? STATUS.none;
      return (
        <Badge variant={s.variant} title={s.title}>
          {s.label}
        </Badge>
      );
    },
    sortValue: (p) => p.withdrawStatus,
  },
  {
    key: "startMs",
    header: "Exit start",
    // the API only sends the window while a withdrawal is queued or open
    cell: (p) =>
      p.startMs ? formatDateTime(p.startMs) : <span className="text-muted-foreground">—</span>,
    sortValue: (p) => p.startMs || Infinity,
  },
  {
    key: "endMs",
    header: "Exit end",
    cell: (p) =>
      p.endMs ? formatDateTime(p.endMs) : <span className="text-muted-foreground">—</span>,
    sortValue: (p) => p.endMs || Infinity,
  },
];

/** How much of the jrDOLA supply is sitting in the queue, waiting for an exit window. */
function QueuedShare({ positions }: { positions: JrDolaStakerPosition[] }) {
  // queued shares are held by the escrow, so they're still part of totalSupply
  const { jrDolaSupply } = useJdolaStaking();
  const queuedRows = positions.filter((p) => p.withdrawStatus === "queued");
  const queued = queuedRows.reduce((sum, p) => sum + p.withdrawAmount, 0);
  const queuedDola = queuedRows.reduce((sum, p) => sum + p.withdrawAmountDola, 0);
  const percent = jrDolaSupply > 0 ? (queued / jrDolaSupply) * 100 : 0;

  return (
    <div className="w-fit rounded-xl border border-border/70 bg-muted/30 px-4 py-3">
      <div
        className="text-[11px] uppercase tracking-wide text-muted-foreground"
        title="Withdrawals still waiting out their delay — those already inside their exit window are not counted"
      >
        Queued for exit
      </div>
      <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
        <span className="text-2xl font-semibold tabular-nums">
          {jrDolaSupply > 0 ? formatPercent(percent) : "…"}
        </span>
        <span className="text-sm text-muted-foreground">of jrDOLA supply</span>
      </div>
      <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">
        {shortenNumber(queued, 2)} jrDOLA · {shortenNumber(queuedDola, 2)} DOLA
      </div>
    </div>
  );
}

export function JrDolaStakersTable() {
  const { positions, timestamp, isLoading, isError } = useJrDolaStakers();
  const [hideEmpty, setHideEmpty] = useState(true);

  const rows = useMemo(
    () => (hideEmpty ? positions.filter((p) => !isEmpty(p)) : positions),
    [positions, hideEmpty],
  );
  const emptyCount = positions.length - positions.filter((p) => !isEmpty(p)).length;

  return (
    <div className="space-y-4">
      <QueuedShare positions={positions} />

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <label className="flex w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={hideEmpty}
            onChange={(e) => setHideEmpty(e.target.checked)}
            className="size-4 accent-[var(--color-primary)]"
          />
          Hide closed positions{emptyCount > 0 && ` (${emptyCount})`}
        </label>
        {timestamp > 0 && (
          <span className="text-xs text-muted-foreground">
            {rows.length} {rows.length === 1 ? "position" : "positions"} · updated{" "}
            {formatDateTime(timestamp)}
          </span>
        )}
      </div>

      <SortableTable
        columns={columns}
        rows={rows}
        isLoading={isLoading}
        defaultSort={{ key: "balance", dir: "desc" }}
        minWidth={780}
        emptyText={isError ? "Couldn't load stakers." : "No stakers."}
      />
    </div>
  );
}
