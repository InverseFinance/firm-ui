"use client";

import { useCallback, useId, useMemo, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const RANGES = [
  { key: "1m", days: 30 },
  { key: "3m", days: 90 },
  { key: "6m", days: 180 },
  { key: "1y", days: 365 },
  { key: "all", days: Infinity },
] as const;
type RangeKey = (typeof RANGES)[number]["key"];

export type TSeries = {
  key: string;
  name: string;
  color: string;
  type?: "area" | "line"; // default "area"
  axis?: "left" | "right"; // default "left"
  format: (v: number) => string;
  /** split fill green (≥0) / red (<0), e.g. net issuance rate */
  split?: boolean;
};

export function TimeSeriesChart({
  data,
  series,
  isLoading,
  height = 300,
  defaultRange = "all",
  dualAxis = false,
}: {
  data: { time: number }[];
  series: TSeries[];
  isLoading?: boolean;
  height?: number;
  defaultRange?: RangeKey;
  dualAxis?: boolean;
}) {
  const [range, setRange] = useState<RangeKey>(defaultRange);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  // namespace gradient ids per instance — SVG ids are document-global, so plain
  // ids like "grad-burn" collide across charts and resolve to the wrong fill
  const uid = useId().replace(/:/g, "");
  const gradId = (key: string) => `grad-${uid}-${key}`;

  const toggleSeries = useCallback((key: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        // keep at least one visible
        const visibleCount = series.length - next.size;
        if (visibleCount <= 1) return prev;
        next.add(key);
      }
      return next;
    });
  }, [series.length]);

  const visibleSeries = series.filter((s) => !hidden.has(s.key));

  const view = useMemo(() => {
    const days = RANGES.find((r) => r.key === range)!.days;
    if (!isFinite(days)) return data;
    const cutoff = Date.now() - days * 86_400_000;
    return data.filter((d) => d.time >= cutoff);
  }, [data, range]);

  const leftFormat = visibleSeries.find((s) => (s.axis ?? "left") === "left")?.format;
  const rightFormat = visibleSeries.find((s) => s.axis === "right")?.format;

  // split-color gradient offset (zero crossing) for net-issuance style series
  const splitSeries = visibleSeries.find((s) => s.split);
  const splitOffset = useMemo(() => {
    if (!splitSeries) return 0;
    const vals = view
      .map((d) => (d as Record<string, number>)[splitSeries.key])
      .filter((v) => typeof v === "number" && isFinite(v));
    if (vals.length === 0) return 0;
    const max = Math.max(...vals, 0);
    const min = Math.min(...vals, 0);
    if (max <= 0) return 0;
    if (min >= 0) return 1;
    const off = max / (max - min);
    return isFinite(off) ? Math.min(1, Math.max(0, off)) : 0;
  }, [view, splitSeries]);

  // color map for tooltip
  const colorByName = useMemo(() => {
    const map = new Map<string, string>();
    series.forEach((s) => map.set(s.name, s.color));
    return map;
  }, [series]);

  return (
    <div className="space-y-2">
      <div className="flex justify-end gap-1">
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

      {isLoading ? (
        <Skeleton className="w-full" style={{ height }} />
      ) : view.length === 0 ? (
        <p className="py-16 text-center text-sm text-muted-foreground" style={{ minHeight: height }}>
          No data for this range.
        </p>
      ) : (
        <div className="w-full" style={{ height }}>
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={view} margin={{ top: 4, right: 8, bottom: 0, left: 8 }}>
              <defs>
                {series.map((s) =>
                  s.split ? (
                    <linearGradient key={s.key} id={gradId(s.key)} x1="0" y1="0" x2="0" y2="1">
                      <stop offset={`${splitOffset * 100}%`} stopColor="var(--color-success)" stopOpacity={0.35} />
                      <stop offset={`${splitOffset * 100}%`} stopColor="var(--color-destructive)" stopOpacity={0.35} />
                    </linearGradient>
                  ) : (
                    <linearGradient key={s.key} id={gradId(s.key)} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={s.color} stopOpacity={0.3} />
                      <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                    </linearGradient>
                  ),
                )}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" opacity={0.4} vertical={false} />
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
                minTickGap={44}
              />
              <YAxis
                yAxisId="left"
                tickFormatter={(v: number) => (leftFormat ? leftFormat(v) : String(v))}
                tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                axisLine={false}
                tickLine={false}
                width={64}
              />
              {dualAxis && (
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tickFormatter={(v: number) => (rightFormat ? rightFormat(v) : String(v))}
                  tick={{ fontSize: 11, fill: "var(--color-muted-foreground)" }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                />
              )}
              <Tooltip
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  return (
                    <div style={{ backgroundColor: "var(--color-popover)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12, padding: "8px 12px" }}>
                      <div style={{ color: "var(--color-foreground)", marginBottom: 4 }}>{new Date(Number(label)).toLocaleDateString()}</div>
                      {payload.map((entry) => {
                        const s = series.find((x) => x.key === entry.dataKey);
                        const color = s?.color ?? "var(--color-foreground)";
                        return (
                          <div key={String(entry.dataKey)} style={{ color, padding: "1px 0" }}>
                            {s?.name ?? entry.name}: {s ? s.format(Number(entry.value)) : String(entry.value)}
                          </div>
                        );
                      })}
                    </div>
                  );
                }}
              />
              {splitSeries && (
                <ReferenceLine yAxisId="left" y={0} stroke="var(--color-border)" />
              )}
              <Legend
                onClick={(e) => {
                  const s = series.find((x) => x.name === e.value);
                  if (s) toggleSeries(s.key);
                }}
                formatter={(value) => {
                  const s = series.find((x) => x.name === value);
                  const isHidden = s ? hidden.has(s.key) : false;
                  return (
                    <span style={{ fontSize: 12, cursor: "pointer", opacity: isHidden ? 0.35 : 1 }}>
                      {value}
                    </span>
                  );
                }}
                iconType="plainline"
              />
              {series.map((s) =>
                (s.type ?? "area") === "line" ? (
                  <Line
                    key={s.key}
                    yAxisId={dualAxis ? (s.axis ?? "left") : "left"}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={2}
                    dot={false}
                    isAnimationActive={false}
                    hide={hidden.has(s.key)}
                  />
                ) : (
                  <Area
                    key={s.key}
                    yAxisId={dualAxis ? (s.axis ?? "left") : "left"}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.split ? "var(--color-muted-foreground)" : s.color}
                    strokeWidth={2}
                    fill={`url(#${gradId(s.key)})`}
                    fillOpacity={1}
                    dot={false}
                    isAnimationActive={false}
                    hide={hidden.has(s.key)}
                  />
                ),
              )}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
