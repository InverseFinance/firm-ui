"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";
import { Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import type { PortfolioPosition } from "@/hooks/use-portfolio";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDollar, formatNumber, formatPercent, shortenNumber } from "@/lib/format";
import { getRiskLevel, RISK_COLORS } from "@/lib/firm-math";

const PALETTE = [
  "#34d399", "#60a5fa", "#f472b6", "#fbbf24", "#a78bfa",
  "#f87171", "#2dd4bf", "#fb923c", "#a3e635", "#22d3ee",
  "#e879f9", "#94a3b8",
];

export type PieSlice = {
  /** market name — also the recharts slice key */
  name: string;
  /** the charted amount, in USD */
  value: number;
  position: PortfolioPosition;
};

const PANEL_W = 288; // w-72

/** Slice details, portaled to <body> and anchored to the click point. */
function SlicePopover({
  slice,
  total,
  color,
  at,
  onClose,
}: {
  slice: PieSlice;
  total: number;
  color: string;
  at: { x: number; y: number };
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { position: p } = slice;

  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    // defer: the click that opened the panel is still propagating
    const id = window.setTimeout(() => document.addEventListener("mousedown", onDown), 0);
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  // keep the panel fully on-screen whichever slice was clicked
  const width = Math.min(PANEL_W, window.innerWidth - 16);
  const left = Math.min(Math.max(8, at.x - width / 2), window.innerWidth - width - 8);
  const top = Math.min(at.y + 12, window.innerHeight - 8);

  const share = total > 0 ? (slice.value / total) * 100 : 0;
  const risk = getRiskLevel(p.perc);

  const rows: [string, React.ReactNode][] = [
    ["Share", formatPercent(share, 1)],
    ["Deposits", `${shortenNumber(p.deposits, 4)} (${formatDollar(p.depositsUsd, 2)})`],
    ["Debt", p.debt > 0 ? `${shortenNumber(p.debt, 2)} DOLA` : "—"],
    [
      "Borrow limit used",
      p.debt > 0 ? (
        <span style={{ color: RISK_COLORS[risk] }}>{formatPercent(100 - p.perc, 1)}</span>
      ) : (
        "—"
      ),
    ],
    ["Liquidation price", p.liquidationPrice ? formatDollar(p.liquidationPrice, 4) : "—"],
    ["Collateral factor", formatPercent(p.market.collateralFactor * 100, 0)],
  ];

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      style={{ position: "fixed", top, left, width, borderTopColor: color }}
      className="z-50 max-h-[70vh] overflow-y-auto rounded-xl border border-t-2 border-border bg-popover text-popover-foreground shadow-xl"
    >
      <div className="flex items-center gap-2 border-b border-border/60 px-3.5 py-3">
        <AssetIcon market={p.market} size={28} />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold">{p.market.name}</div>
          <div className="text-xs text-muted-foreground">{formatDollar(slice.value, 2)}</div>
        </div>
      </div>

      <dl className="space-y-1.5 px-3.5 py-3 text-xs">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums font-medium">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="border-t border-border/60 p-2">
        <Button asChild size="sm" className="w-full">
          <Link href={`/markets/${p.market.name}`}>
            Go to {p.market.name} market
            <ArrowRight className="size-3.5" />
          </Link>
        </Button>
      </div>
    </div>,
    document.body,
  );
}

export function PositionsPie({
  title,
  slices,
  isLoading,
  icon: Icon,
  emptyLabel,
  valueLabel,
  isUsd = true
}: {
  title: string;
  slices: PieSlice[];
  isLoading: boolean;
  icon: LucideIcon;
  emptyLabel: string;
  /** how the slice amount reads in the tooltip, e.g. "DOLA borrowed" */
  valueLabel: string;
  isUsd?: boolean;
}) {
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<{ slice: PieSlice; at: { x: number; y: number } } | null>(null);

  const colorByName = useMemo(() => {
    const map = new Map<string, string>();
    slices.forEach((s, i) => map.set(s.name, PALETTE[i % PALETTE.length]));
    return map;
  }, [slices]);

  const toggleSlice = (name: string) =>
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else if (slices.length - next.size > 1) next.add(name);
      return next;
    });

  const visible = slices.filter((s) => !hidden.has(s.name));
  const total = visible.reduce((s, e) => s + e.value, 0);

  const formatFunc = isUsd ? formatDollar : formatNumber

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          {title}{" "}
          <span className="text-sm font-normal text-muted-foreground">({formatFunc(total, 0)})</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-72 w-full" />
        ) : slices.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted-foreground">{emptyLabel}</p>
        ) : (
          <>
            <div className="h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={visible}
                    dataKey="value"
                    nameKey="name"
                    innerRadius="45%"
                    outerRadius="75%"
                    paddingAngle={2}
                    stroke="none"
                    className="cursor-pointer outline-none"
                    // anchor the details panel to wherever the slice was clicked
                    onClick={(datum, index, event) => {
                      const slice = visible.find((s) => s.name === datum.name) ?? visible[index];
                      if (!slice) return;
                      const { clientX, clientY } = event as unknown as Partial<MouseEvent>;
                      setSelected({
                        slice,
                        at: { x: clientX ?? window.innerWidth / 2, y: clientY ?? 120 },
                      });
                    }}
                  >
                    {visible.map((s) => (
                      <Cell key={s.name} fill={colorByName.get(s.name) ?? PALETTE[0]} />
                    ))}
                  </Pie>
                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload?.length) return null;
                      const name = String(payload[0].name);
                      const val = Number(payload[0].value);
                      return (
                        <div
                          style={{
                            backgroundColor: "var(--color-popover)",
                            border: "1px solid var(--color-border)",
                            borderRadius: 8,
                            fontSize: 12,
                            padding: "8px 12px",
                          }}
                        >
                          <div style={{ fontWeight: 'bold', color: colorByName.get(name) ?? "var(--color-foreground)" }}>
                            {name}:
                          </div>
                          <div style={{ color: colorByName.get(name) ?? "var(--color-foreground)" }}>
                            {formatFunc(val, 0)} (
                            {total > 0 ? ((val / total) * 100).toFixed(1) : 0}%)
                          </div>
                          <div style={{ color: "var(--color-muted-foreground)", marginTop: 2 }}>
                            Click slice for position details
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend
                    content={() => (
                      <ul style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, padding: 0, margin: "12px 0 0", listStyle: "none" }}>
                        {slices.map((s, i) => (
                          <li
                            key={s.name}
                            onClick={() => toggleSlice(s.name)}
                            style={{ display: "flex", alignItems: "center", gap: 4, cursor: "pointer", opacity: hidden.has(s.name) ? 0.35 : 1 }}
                          >
                            <svg width={8} height={8}><circle cx={4} cy={4} r={4} fill={PALETTE[i % PALETTE.length]} /></svg>
                            <span style={{ fontSize: 12 }}>{s.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </>
        )}
      </CardContent>

      {selected && (
        <SlicePopover
          slice={selected.slice}
          total={total}
          color={colorByName.get(selected.slice.name) ?? PALETTE[0]}
          at={selected.at}
          onClose={() => setSelected(null)}
        />
      )}
    </Card>
  );
}
