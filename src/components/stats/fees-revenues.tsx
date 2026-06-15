"use client";

import { useMemo } from "react";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Flame } from "lucide-react";
import { useDbrEmissions, useFirmPositions } from "@/hooks/use-firm-stats";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDollar, shortenNumber } from "@/lib/format";

function Metric({
  label,
  value,
  sub,
  loading,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  loading?: boolean;
  tone?: "success" | "destructive";
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div
          className={cn(
            "mt-1 text-xl font-semibold tabular-nums",
            tone === "success" && "text-success",
            tone === "destructive" && "text-destructive",
          )}
        >
          {value}
        </div>
      )}
      {sub && !loading && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function FeesRevenues() {
  const { totalSupply, totalBurnedToDate, yearlyIssuance, priceUsd, priceHistory, isLoading } =
    useDbrEmissions();
  const { totals, isLoading: posLoading } = useFirmPositions();

  // Borrowers burn DBR at totalDebt DBR/year; stakers are issued yearlyIssuance DBR/year.
  const annualFeesDbr = totals.debt; // DBR/year
  const annualRevenueDbr = yearlyIssuance; // DBR/year
  const annualFeesUsd = annualFeesDbr * priceUsd;
  const annualRevenueUsd = annualRevenueDbr * priceUsd;
  const netUsd = annualFeesUsd - annualRevenueUsd;

  const priceData = useMemo(
    () => priceHistory.map(([time, price]) => ({ time, price })).filter((d) => !!d.time),
    [priceHistory],
  );

  const loading = isLoading || posLoading;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Metric
          label="Annualized Fees (DBR burn)"
          value={formatDollar(annualFeesUsd, 0)}
          sub={`${shortenNumber(annualFeesDbr, 2)} DBR / year`}
          loading={loading}
          tone="success"
        />
        <Metric
          label="Annualized Revenue (DBR issuance)"
          value={formatDollar(annualRevenueUsd, 0)}
          sub={`${shortenNumber(annualRevenueDbr, 2)} DBR / year`}
          loading={loading}
        />
        <Metric
          label="Net annualized (fees − issuance)"
          value={formatDollar(netUsd, 0)}
          sub={netUsd >= 0 ? "DBR net deflationary" : "DBR net inflationary"}
          loading={loading}
          tone={netUsd >= 0 ? "success" : "destructive"}
        />
        <Metric
          label="DBR burned to date"
          value={`${shortenNumber(totalBurnedToDate, 2)} DBR`}
          sub={formatDollar(totalBurnedToDate * priceUsd, 0)}
          loading={loading}
        />
        <Metric
          label="DBR yearly issuance"
          value={`${shortenNumber(yearlyIssuance, 2)} DBR`}
          sub="Streamed to INV stakers"
          loading={loading}
        />
        <Metric
          label="DBR total supply"
          value={`${shortenNumber(totalSupply, 2)} DBR`}
          sub={`Price ${formatDollar(priceUsd, 4)}`}
          loading={loading}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Flame className="size-4" />
            </span>
            DBR price history
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-64 w-full" />
          ) : priceData.length === 0 ? (
            <p className="py-16 text-center text-sm text-muted-foreground">No price history.</p>
          ) : (
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={priceData} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
                  <defs>
                    <linearGradient id="dbrPriceFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.3} />
                      <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis
                    dataKey="time"
                    type="number"
                    scale="time"
                    domain={["dataMin", "dataMax"]}
                    tickFormatter={(t: number) =>
                      new Date(t).toLocaleDateString("en-US", { month: "short", year: "2-digit" })
                    }
                    tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    minTickGap={48}
                  />
                  <YAxis
                    tickFormatter={(v: number) => formatDollar(v, 3, true)}
                    tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                    axisLine={false}
                    tickLine={false}
                    width={64}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "var(--color-popover)",
                      border: "1px solid var(--color-border)",
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                    labelFormatter={(t) => new Date(Number(t)).toLocaleDateString()}
                    formatter={(value) => [formatDollar(Number(value), 4), "DBR price"]}
                  />
                  <Area
                    type="monotone"
                    dataKey="price"
                    stroke="var(--color-primary)"
                    strokeWidth={2}
                    fill="url(#dbrPriceFill)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Borrowers consume (burn) DBR at a rate equal to their outstanding DOLA debt — one DBR per
        DOLA per year. New DBR is issued via streaming to INV stakers on FiRM, plus DSA and virtual
        DBR auctions. There is no max supply.{" "}
        <a
          href="https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dbr#dbr-supply-and-issuance"
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          DBR issuance documentation
        </a>
        .
      </p>
    </div>
  );
}
