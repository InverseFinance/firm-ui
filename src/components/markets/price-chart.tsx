"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { apiGet } from "@/lib/api";
import { formatDollar } from "@/lib/format";
import { cn } from "@/lib/utils";

type HistoPrices = {
  timestamp: number;
  oraclePrices: number[];
  timestamps: number[];
};

const RANGES = [
  { key: "1m", days: 30 },
  { key: "3m", days: 90 },
  { key: "6m", days: 180 },
  { key: "all", days: Infinity },
] as const;

export function PriceChart({ market }: { market: FirmMarket }) {
  const [range, setRange] = useState<(typeof RANGES)[number]["key"]>("3m");

  const query = useQuery({
    queryKey: ["firm", "histo-prices", market.address],
    queryFn: () =>
      apiGet<HistoPrices>(`/f2/daily-histo-oracle-prices?v=2&market=${market.address}`),
    staleTime: 5 * 60_000,
  });

  const data = useMemo(() => {
    const prices = query.data?.oraclePrices ?? [];
    const times = query.data?.timestamps ?? [];
    const all = prices
      .map((price, i) => ({ time: times[i], price }))
      .filter((d) => !!d.time && isFinite(d.price));
    const days = RANGES.find((r) => r.key === range)!.days;
    if (!isFinite(days)) return all;
    const cutoff = Date.now() - days * 86_400_000;
    return all.filter((d) => d.time >= cutoff);
  }, [query.data, range]);

  const precision = market.price < 10 ? 4 : 2;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-base">{market.name} oracle price</CardTitle>
        <div className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              onClick={() => setRange(r.key)}
              className={cn(
                "rounded-md px-2 py-1 text-xs font-medium transition-colors",
                range === r.key
                  ? "bg-primary/15 text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {r.key.toUpperCase()}
            </button>
          ))}
        </div>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <Skeleton className="h-56 w-full" />
        ) : data.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No price history available.</p>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
                <defs>
                  <linearGradient id="priceFill" x1="0" y1="0" x2="0" y2="1">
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
                    new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" })
                  }
                  tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={40}
                />
                <YAxis
                  dataKey="price"
                  domain={["auto", "auto"]}
                  tickFormatter={(v: number) => formatDollar(v, precision, true)}
                  tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  width={70}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--color-popover)",
                    border: "1px solid var(--color-border)",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                  labelStyle={{ color: "var(--color-foreground)" }}
                  itemStyle={{ color: "var(--color-foreground)" }}
                  labelFormatter={(t) => new Date(Number(t)).toLocaleDateString()}
                  formatter={(value) => [formatDollar(Number(value), precision), "Price"]}
                />
                <Area
                  type="monotone"
                  dataKey="price"
                  stroke="var(--color-primary)"
                  strokeWidth={2}
                  fill="url(#priceFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
