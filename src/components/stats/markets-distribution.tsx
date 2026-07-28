"use client";

import { useCallback, useMemo, useState } from "react";
import { PieChart as PieIcon, Receipt, type LucideIcon } from "lucide-react";
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { useMarkets } from "@/hooks/use-markets";
import { useFirmTvl } from "@/hooks/use-firm-stats";
import { isBtcOrEth, isLpMarket } from "@/lib/markets";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatDollar, shortenNumber } from "@/lib/format";

const PALETTE = [
  "#34d399", "#60a5fa", "#f472b6", "#fbbf24", "#a78bfa",
  "#f87171", "#2dd4bf", "#fb923c", "#a3e635", "#22d3ee",
  "#e879f9", "#94a3b8",
];

type CategoryKey = "all" | "btceth" | "stable" | "stableLp" | "nonstable";

const CATEGORIES: { key: CategoryKey; label: string; match: (m: FirmMarket) => boolean }[] = [
  { key: "all", label: "All", match: () => true },
  { key: "btceth", label: "BTC / ETH", match: isBtcOrEth },
  { key: "stable", label: "Stablecoins", match: (m) => !!m.underlying?.isStable && !isLpMarket(m) },
  { key: "stableLp", label: "Stable LPs", match: isLpMarket },
  { key: "nonstable", label: "Non-stable", match: (m) => !m.underlying?.isStable },
];

const isStableCollateral = (m: FirmMarket) => !!m.underlying?.isStable || isLpMarket(m);

type Slice = { name: string; value: number };

function toSlices(entries: { name: string; value: number }[], maxSlices = 10): Slice[] {
  const sorted = entries.filter((e) => e.value > 0).sort((a, b) => b.value - a.value);
  if (sorted.length <= maxSlices) return sorted;
  const top = sorted.slice(0, maxSlices - 1);
  const others = sorted.slice(maxSlices - 1).reduce((s, e) => s + e.value, 0);
  return [...top, { name: "Others", value: others }];
}

function DistributionPie({
  title,
  slices,
  isLoading,
  icon: Icon,
}: {
  title: string;
  slices: Slice[];
  isLoading: boolean;
  icon: LucideIcon;
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const toggleSlice = useCallback((name: string) => {
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(name)) {
        next.delete(name);
      } else {
        const visibleCount = slices.length - next.size;
        if (visibleCount <= 1) return prev;
        next.add(name);
      }
      return next;
    });
  }, [slices.length]);

  const visibleSlices = slices.filter((s) => !hidden.has(s.name));
  const total = visibleSlices.reduce((s, e) => s + e.value, 0);

  // build color map from original slices so colors stay stable
  const colorByName = useMemo(() => {
    const map = new Map<string, string>();
    slices.forEach((s, i) => map.set(s.name, PALETTE[i % PALETTE.length]));
    return map;
  }, [slices]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          {title}{" "}
          <span className="text-sm font-normal text-muted-foreground">({formatDollar(total, 0)})</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : slices.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">No data for this filter.</p>
        ) : (
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={visibleSlices} dataKey="value" nameKey="name" innerRadius="45%" outerRadius="75%" paddingAngle={2} stroke="none">
                  {visibleSlices.map((s) => (
                    <Cell key={s.name} fill={colorByName.get(s.name) ?? PALETTE[0]} />
                  ))}
                </Pie>
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const entry = payload[0];
                    const name = String(entry.name);
                    const val = Number(entry.value);
                    const color = colorByName.get(name) ?? "var(--color-foreground)";
                    return (
                      <div style={{ backgroundColor: "var(--color-popover)", border: "1px solid var(--color-border)", borderRadius: 8, fontSize: 12, padding: "8px 12px" }}>
                        <div style={{ color }}>
                          {name}: {formatDollar(val, 0)} ({total > 0 ? ((val / total) * 100).toFixed(1) : 0}%)
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  content={() => (
                    <ul style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, padding: 0, margin: "12px 0 0", listStyle: "none" }}>
                      {slices.map((s, i) => {
                        const color = PALETTE[i % PALETTE.length];
                        const isHidden = hidden.has(s.name);
                        return (
                          <li key={s.name} onClick={() => toggleSlice(s.name)} style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer", opacity: isHidden ? 0.35 : 1 }}>
                            <svg width={8} height={8}><circle cx={4} cy={4} r={4} fill={color} /></svg>
                            <span style={{ fontSize: 12 }}>{s.name}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function MarketsDistribution() {
  const { markets, isLoading: marketsLoading } = useMarkets();
  const { tvls, isLoading: tvlLoading } = useFirmTvl();
  const [category, setCategory] = useState<CategoryKey>("all");
  const [groupByType, setGroupByType] = useState(true);

  const tvlByAddress = useMemo(() => {
    const map = new Map<string, number>();
    tvls.forEach((t) => map.set(t.market.address.toLowerCase(), t.tvl));
    return map;
  }, [tvls]);

  const { tvlSlices, debtSlices } = useMemo(() => {
    const matcher = CATEGORIES.find((c) => c.key === category)!.match;
    const included = markets.filter(matcher);

    const entry = (m: FirmMarket, value: number) => ({
      name: groupByType ? (isStableCollateral(m) ? "Stable Collaterals" : "Volatile Collaterals") : m.name,
      value,
    });

    const agg = (entries: { name: string; value: number }[]) => {
      const map = new Map<string, number>();
      entries.forEach((e) => map.set(e.name, (map.get(e.name) ?? 0) + e.value));
      return toSlices([...map.entries()].map(([name, value]) => ({ name, value })));
    };

    return {
      tvlSlices: agg(included.map((m) => entry(m, tvlByAddress.get(m.address.toLowerCase()) ?? 0))),
      debtSlices: agg(included.map((m) => entry(m, m.totalDebt || 0))),
    };
  }, [markets, tvlByAddress, category, groupByType]);

  const isLoading = marketsLoading || tvlLoading;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              onClick={() => setCategory(c.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                category === c.key
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
          <input
            type="checkbox"
            checked={groupByType}
            onChange={(e) => setGroupByType(e.target.checked)}
            className="size-4 accent-[var(--color-primary)]"
          />
          Group by collateral type
        </label>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <DistributionPie title="Distribution by TVL" slices={tvlSlices} isLoading={isLoading} icon={PieIcon} />
        <DistributionPie title="Distribution by Debt" slices={debtSlices} isLoading={isLoading} icon={Receipt} />
      </div>

      <p className="text-xs text-muted-foreground">
        Stable Collaterals = stablecoins and stable LPs,
        Volatile Collaterals = everything else.
      </p>
    </div>
  );
}
