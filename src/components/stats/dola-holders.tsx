"use client";

// The DOLA Holders tab on /stats: the largest holders in a table, and beside it
// the supply split between the biggest few and everyone else.
import { useMemo } from "react";
import { PieChart } from "lucide-react";
import { useDolaTopHolders, type DolaHolder } from "@/hooks/use-firm-stats";
import { AccountLink } from "@/components/stats/account-link";
import { DistributionPie } from "@/components/stats/markets-distribution";
import { SortableTable, type Column } from "@/components/stats/sortable-table";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { formatDateTime, formatPercent, shortAddress, shortenNumber } from "@/lib/format";

const TABLE_ROWS = 50;
// the pie's tenth slice is everyone after these
const PIE_HOLDERS = 9;

const dola = (value: number) => `${shortenNumber(value, 2)} DOLA`;

type Row = DolaHolder & { rank: number };

/** The API's label over the address when it has one, else the address the way AccountLink names it. */
function Holder({ holder }: { holder: DolaHolder }) {
  if (!holder.label) {
    return holder.address ? (
      <AccountLink address={holder.address} />
    ) : (
      <span className="text-muted-foreground">Unknown</span>
    );
  }
  return (
    <div className="leading-tight">
      <div className="font-medium">{holder.label}</div>
      {holder.address && (
        <a
          href={`https://etherscan.io/address/${holder.address}`}
          target="_blank"
          rel="noreferrer"
          title={holder.address}
          className="font-mono text-xs text-muted-foreground hover:text-primary hover:underline"
        >
          {shortAddress(holder.address, 4, false)}
        </a>
      )}
    </div>
  );
}

const columns: Column<Row>[] = [
  {
    key: "rank",
    header: "#",
    cell: (r) => <span className="text-muted-foreground">{r.rank}</span>,
    sortValue: (r) => r.rank,
  },
  {
    key: "holder",
    header: "Holder",
    cell: (r) => <Holder holder={r} />,
    sortValue: (r) => (r.label ?? r.address ?? "").toLowerCase(),
  },
  { key: "balance", header: "Balance", align: "right", cell: (r) => dola(r.balance), sortValue: (r) => r.balance },
  {
    key: "share",
    header: "Share of supply",
    align: "right",
    cell: (r) => formatPercent(r.supplyPercentage),
    sortValue: (r) => r.supplyPercentage,
  },
];

/** The biggest holders as slices, and "Others" for the rest of the total supply. */
function SupplyPie({
  holders,
  totalSupply,
  isLoading,
}: {
  holders: DolaHolder[];
  totalSupply: number;
  isLoading: boolean;
}) {
  const slices = useMemo(() => {
    const top = holders.slice(0, PIE_HOLDERS);
    const seen = new Set<string>();
    const named = top.map((h) => {
      let name = h.label || (h.address ? shortAddress(h.address) : "Unknown");
      // names key the slice colors and the legend, so they have to be unique
      if (seen.has(name) && h.address) name = `${name} (${shortAddress(h.address, 4, false)})`;
      seen.add(name);
      return { name, value: h.balance };
    });
    const others = totalSupply - top.reduce((sum, h) => sum + h.balance, 0);
    return others > 0 ? [...named, { name: "Others", value: others }] : named;
  }, [holders, totalSupply]);

  return (
    <DistributionPie
      title="Share of DOLA supply"
      slices={slices}
      isLoading={isLoading}
      icon={PieChart}
      formatValue={dola}
    />
  );
}

export function DolaHolders() {
  const { holders, totalSupply, timestamp, isLoading, isError } = useDolaTopHolders();
  const rows = useMemo<Row[]>(
    () => holders.slice(0, TABLE_ROWS).map((h, i) => ({ ...h, rank: i + 1 })),
    [holders],
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start">
      <div className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground">
            Top {TABLE_ROWS} holders
          </h2>
          {timestamp > 0 && (
            <span className="text-xs text-muted-foreground">updated {formatDateTime(timestamp)}</span>
          )}
        </div>
        <ErrorBoundary name="DOLA holders" resetKeys={[rows]}>
          <SortableTable
            columns={columns}
            rows={rows}
            isLoading={isLoading}
            defaultSort={{ key: "balance", dir: "desc" }}
            minWidth={520}
            emptyText={isError ? "Couldn't load the DOLA holders." : "No holders."}
          />
        </ErrorBoundary>
      </div>

      {/* leads on small screens, where the table is a long scroll; stays in view beside it on wide ones */}
      <div className="order-first lg:sticky lg:top-24 lg:order-none">
        <ErrorBoundary name="Share of DOLA supply" resetKeys={[holders]}>
          <SupplyPie holders={holders} totalSupply={totalSupply} isLoading={isLoading} />
        </ErrorBoundary>
      </div>
    </div>
  );
}
