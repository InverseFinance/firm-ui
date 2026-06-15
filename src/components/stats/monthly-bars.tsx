"use client";

import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Skeleton } from "@/components/ui/skeleton";

export type MonthlyBar = { label: string; value: number };

export function MonthlyBars({
  data,
  isLoading,
  color = "var(--color-primary)",
  valueFormatter,
  height = 240,
}: {
  data: MonthlyBar[];
  isLoading?: boolean;
  color?: string;
  valueFormatter: (v: number) => string;
  height?: number;
}) {
  if (isLoading) return <Skeleton className="w-full" style={{ height }} />;
  if (data.length === 0 || data.every((d) => d.value === 0)) {
    return (
      <p className="py-16 text-center text-sm text-muted-foreground" style={{ minHeight: height }}>
        No data for this range.
      </p>
    );
  }
  return (
    <div className="w-full" style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            axisLine={false}
            tickLine={false}
            interval="preserveStartEnd"
            minTickGap={8}
          />
          <YAxis
            tickFormatter={(v: number) => valueFormatter(v)}
            tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
            axisLine={false}
            tickLine={false}
            width={64}
          />
          <Tooltip
            cursor={{ fill: "var(--color-primary)", opacity: 0.08 }}
            contentStyle={{
              backgroundColor: "var(--color-popover)",
              border: "1px solid var(--color-border)",
              borderRadius: 8,
              fontSize: 12,
            }}
            formatter={(value) => [valueFormatter(Number(value)), ""]}
            labelStyle={{ color: "var(--color-foreground)" }}
            itemStyle={{ color: "var(--color-foreground)" }}
          />
          <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={48}>
            {data.map((_, i) => (
              <Cell key={i} fill={color} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
