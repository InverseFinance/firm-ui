"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, TrendingUp, TrendingDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InfoTip } from "@/components/markets/info-tip";
import {
  PRICE_IMPACT_HIGH_PERC,
  PRICE_IMPACT_WARN_PERC,
  priceImpactLevel,
  type PriceImpact,
  type PriceImpactLevel,
} from "@/lib/firm-ale";
import { swapReferencePrice } from "@/lib/firm-math";
import { shortenNumber } from "@/lib/format";
import { isStableCollateral } from "@/lib/markets";
import { cn } from "@/lib/utils";
import type { FirmMarket } from "@/types/firm";

export function LeverageToggle({
  direction,
  enabled,
  onToggle,
  disabledReason,
}: {
  direction: "up" | "down";
  enabled: boolean;
  onToggle: (v: boolean) => void;
  disabledReason?: string;
}) {
  const Icon = direction === "up" ? TrendingUp : TrendingDown;
  return (
    <label
      className={cn(
        "flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-accent/30 px-4 py-3",
        disabledReason ? "opacity-50" : "cursor-pointer",
      )}
    >
      <span className="flex font-extrabold items-center gap-2 text-sm">
        <Icon className="size-4 text-primary" />
        {direction === "up" ? "Leverage (boost exposure)" : "Deleverage (sell collateral to repay)"}
      </span>
      <input
        type="checkbox"
        checked={enabled}
        disabled={!!disabledReason}
        onChange={(e) => onToggle(e.target.checked)}
        className="size-4 accent-[var(--color-primary)]"
      />
    </label>
  );
}

export function LeverageSlider({
  level,
  min,
  max,
  onChange,
}: {
  level: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  const [text, setText] = useState(level.toFixed(2));
  useEffect(() => setText(level.toFixed(2)), [level]);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);
  // level being dragged: the gauge follows the pointer, the parent is only
  // notified on release (a quote is fetched for every committed level)
  const [dragLevel, setDragLevel] = useState<number | null>(null);
  const shownLevel = dragLevel ?? level;

  // the level is handled with a 0.01 granularity (both typed and dragged)
  const snap = (v: number) => Math.min(max, Math.max(min, Math.round(v * 100) / 100));

  const commit = (val?: string) => {
    clearTimeout(timerRef.current);
    const v = parseFloat(val ?? text);
    if (isNaN(v)) {
      setText(level.toFixed(2));
      return;
    }
    onChange(snap(v));
  };

  const handleTextChange = (raw: string) => {
    if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
    setText(raw);
    clearTimeout(timerRef.current);
    if (raw !== "") {
      timerRef.current = setTimeout(() => commit(raw), 500);
    }
  };

  useEffect(() => () => clearTimeout(timerRef.current), []);

  // --- curved horizontal gauge (quadratic bezier, slightly bowed upward) ---
  const X0 = 20, X2 = 290, TY = 30, CPY = 10;
  const CPX = (X0 + X2) / 2; // 155
  const SPAN = X2 - X0; // 270
  const RISE = TY - CPY; // 20 → peak rise = 10px at midpoint
  const VW = 310, VH = 46, STROKE = 10;

  // bezier point at t ∈ [0,1]: x is linear, y is parabolic
  const bx = (t: number) => X0 + SPAN * t;
  const by = (t: number) => TY - 2 * RISE * t * (1 - t);

  const frac = Math.max(0, Math.min(1, (shownLevel - min) / (max - min)));
  const thumbX = bx(frac);
  const thumbY = by(frac);

  // full background path
  const bgPath = `M ${X0} ${TY} Q ${CPX} ${CPY} ${X2} ${TY}`;
  // filled portion (de Casteljau split at t = frac)
  const fillPath =
    frac > 0.005
      ? `M ${X0} ${TY} Q ${X0 + (CPX - X0) * frac} ${TY + (CPY - TY) * frac} ${thumbX} ${thumbY}`
      : "";

  // color at current level: green (120) → yellow (60) → red (0)
  const hue = Math.round(120 * (1 - frac));
  const color = `hsl(${hue} 72% 45%)`;

  // ticks (vertical, below the track)
  const NTICKS = 10;
  const ticks = Array.from({ length: NTICKS + 1 }, (_, i) => {
    const t = i / NTICKS;
    const major = i === 0 || i === NTICKS || i === NTICKS / 2;
    return { x: bx(t), y: by(t) + STROKE / 2 + 2, len: major ? 6 : 4, major };
  });

  // --- pointer interaction (x maps linearly to t) ---
  const pointerToLevel = (clientX: number) => {
    const svg = svgRef.current;
    if (!svg) return level;
    const rect = svg.getBoundingClientRect();
    const mx = (clientX - rect.left) * (VW / rect.width);
    const t = Math.max(0, Math.min(1, (mx - X0) / SPAN));
    return snap(min + t * (max - min));
  };

  const drag = (clientX: number) => {
    const v = pointerToLevel(clientX);
    setDragLevel(v);
    setText(v.toFixed(2));
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    dragging.current = true;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    drag(e.clientX);
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragging.current) return;
    drag(e.clientX);
  };
  const onUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    // commit the dragged level, once
    if (dragLevel !== null) {
      clearTimeout(timerRef.current);
      onChange(dragLevel);
      setDragLevel(null);
    }
  };
  // interrupted drag (e.g. the browser took over the gesture): keep the current level
  const onCancel = () => {
    dragging.current = false;
    setDragLevel(null);
    setText(level.toFixed(2));
  };

  return (
    <div className="select-none space-y-1">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${VW} ${VH}`}
        className="w-full cursor-pointer"
        style={{ touchAction: "none" }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        <defs>
          <linearGradient id="lev-grad" gradientUnits="userSpaceOnUse" x1={X0} y1="0" x2={X2} y2="0">
            <stop offset="0%" stopColor="hsl(120 72% 45%)" />
            <stop offset="50%" stopColor="hsl(52 85% 48%)" />
            <stop offset="100%" stopColor="hsl(0 72% 45%)" />
          </linearGradient>
          <filter id="lev-shadow">
            <feDropShadow dx="0" dy="1" stdDeviation="2" floodOpacity="0.18" />
          </filter>
        </defs>

        {/* tick marks */}
        {ticks.map((t, i) => (
          <line
            key={i}
            x1={t.x}
            y1={t.y}
            x2={t.x}
            y2={t.y + t.len}
            stroke="currentColor"
            strokeWidth={t.major ? 1.5 : 0.8}
            className="text-muted-foreground/40"
            strokeLinecap="round"
          />
        ))}

        {/* background track */}
        <path
          d={bgPath}
          fill="none"
          stroke="currentColor"
          strokeWidth={STROKE}
          className="text-muted"
          strokeLinecap="round"
        />

        {/* filled track (gradient) */}
        {fillPath && (
          <path
            d={fillPath}
            fill="none"
            stroke="url(#lev-grad)"
            strokeWidth={STROKE}
            strokeLinecap="round"
          />
        )}

        {/* thumb */}
        <circle
          cx={thumbX}
          cy={thumbY}
          r={8}
          className="fill-card"
          stroke={color}
          strokeWidth={2.5}
          filter="url(#lev-shadow)"
        />
        <circle cx={thumbX} cy={thumbY} r={3} fill={color} />
      </svg>

      {/* min / value / max row */}
      <div className="flex items-center justify-between px-1.5">
        <span className="text-[10px] tabular-nums text-muted-foreground">{min.toFixed(2)}x</span>
        <div className="flex items-center gap-0.5">
          <Input
            inputMode="decimal"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className="h-6 w-14 px-1 text-center text-sm font-bold tabular-nums text-primary"
            aria-label="Leverage level"
          />
          <span className="text-xs font-bold text-primary">x</span>
        </div>
        <span className="text-[10px] tabular-nums text-muted-foreground">{max.toFixed(2)}x</span>
      </div>
    </div>
  );
}

/** What max slippage means where a Safe swaps in rounds (lib/firm-safe-leverage). */
export const SAFE_ROUNDS_SLIPPAGE_HINT =
  "For a Safe, it applies to each round: its minimum sits this much under what its swap gives after the " +
  "rounds before it. A bigger price move before it's executed reverts the batch, costing only gas. Execute it " +
  "through a private RPC (e.g. MEV Blocker, Flashbots Protect) so it can't be sandwiched.";

export function SlippageInput({
  value,
  onChange,
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  /** what it means here, in an ⓘ beside it */
  hint?: string;
}) {
  return (
    <div className="flex items-center justify-between text-sm">
      {hint ? (
        <TooltipProvider delayDuration={200}>
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            Max swap slippage
            <InfoTip label="Max swap slippage" hint={hint} />
          </span>
        </TooltipProvider>
      ) : (
        <span className="text-muted-foreground">Max swap slippage</span>
      )}
      <div className="flex items-center gap-1">
        <Input
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            if (e.target.value === "" || /^\d*\.?\d*$/.test(e.target.value)) onChange(e.target.value);
          }}
          className="h-7 w-16 px-2 text-right text-xs tabular-nums"
        />
        <span className="text-xs text-muted-foreground">%</span>
      </div>
    </div>
  );
}

export function ImpactRow({
  label,
  value,
  loading,
  /** Overrides the value's colour, e.g. to flag a rate that filled badly. */
  valueClassName,
}: {
  label: ReactNode;
  value: string;
  loading?: boolean;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
      <span>{label}</span>
      {loading ? (
        <Skeleton className="h-3.5 w-16" />
      ) : (
        <span className={cn("tabular-nums font-bold text-foreground", valueClassName)}>{value}</span>
      )}
    </div>
  );
}

const PRICE_IMPACT_TONE: Record<PriceImpactLevel, string> = {
  low: "text-success",
  medium: "text-warning",
  high: "text-destructive",
};

/** Text colour of a price impact, by how much it loses. */
export function priceImpactTone(impact: PriceImpact | undefined): string | undefined {
  return impact ? PRICE_IMPACT_TONE[priceImpactLevel(impact.perc)] : undefined;
}

/** A price impact in percent, signed: "-0.42%", "+0.06%", "<0.01%" once it rounds away. */
export function formatPriceImpactPerc(perc: number): string {
  const abs = Math.abs(perc);
  if (abs < 0.01) return "<0.01%";
  return `${perc < 0 ? "-" : "+"}${abs.toFixed(2)}%`;
}

function formatUsd(abs: number): string {
  if (abs < 0.01) return "<$0.01";
  const digits = abs >= 100 ? 0 : 2;
  return abs.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** A price impact in USD, signed: "-$16.80", "+$2.10". */
export function formatPriceImpactUsd(usd: number): string {
  const abs = Math.abs(usd);
  return abs < 0.01 ? formatUsd(abs) : `${usd < 0 ? "-" : "+"}${formatUsd(abs)}`;
}

const PRICE_IMPACT_HINT =
  "What the swap returns against what it gives, the collateral at its oracle price (a Pendle PT at " +
  "Pendle's implied rate: its oracle discounts it further) and DOLA at its market price (not $1, so " +
  "DOLA's distance from its peg doesn't count). Before max slippage. " +
  `Amber from a ${PRICE_IMPACT_WARN_PERC}% loss, red from ${PRICE_IMPACT_HIGH_PERC}%, which has to be confirmed before the swap is sent.`;

/** A leverage or deleverage swap's price impact, coloured by level; "—" when it can't be priced. */
export function PriceImpactRow({
  label,
  impact,
  loading,
}: {
  label: string;
  impact: PriceImpact | undefined;
  loading?: boolean;
}) {
  return (
    <ImpactRow
      label={
        <TooltipProvider delayDuration={200}>
          <span className="inline-flex items-center gap-1">
            {label}
            <InfoTip label="Price impact" hint={PRICE_IMPACT_HINT} />
          </span>
        </TooltipProvider>
      }
      value={impact ? `${formatPriceImpactPerc(impact.perc)} (≈ ${formatPriceImpactUsd(impact.usd)})` : "—"}
      loading={loading}
      valueClassName={priceImpactTone(impact)}
    />
  );
}

/** Flags a price impact from `PRICE_IMPACT_WARN_PERC`, in red once it's high. */
export function PriceImpactWarning({ impact }: { impact: PriceImpact | undefined }) {
  const level = impact ? priceImpactLevel(impact.perc) : "low";
  if (!impact || level === "low") return null;
  return (
    <div
      className={cn(
        "flex items-start gap-2 rounded-lg px-3 py-2 text-sm",
        level === "high" ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning",
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
      <p>
        {level === "high" ? "High price impact" : "Price impact"} of {formatPriceImpactPerc(impact.perc)}: you&apos;d
        lose about {formatUsd(Math.abs(impact.usd))} in the swap. A smaller swap usually moves the price less.
      </p>
    </div>
  );
}

/** Max slippage above which a swap on a stable market has to be confirmed. */
export const STABLE_SLIPPAGE_CONFIRM_PERC = 1;
/** A confirmed price impact holds until it gets this many points worse. */
const IMPACT_RECONFIRM_POINTS = 0.5;

/** What about a leverage or deleverage swap has to be confirmed before it's sent. */
export type SwapRisks = {
  /** a high price impact (from PRICE_IMPACT_HIGH_PERC), in percent */
  impactPerc?: number;
  /** a Pendle PT swapped with no Pendle price to measure its impact against */
  unpriced?: boolean;
  /** on a stable market, a max slippage above STABLE_SLIPPAGE_CONFIRM_PERC, in percent */
  slippage?: number;
};

/**
 * What a quoted swap (`quoted`) needs confirmed. A high price impact loses that much
 * in the swap; with no Pendle price, a PT's loss can't be measured at all; and the max
 * slippage is what a sandwich can take on top, more than a stable market needs.
 */
export function swapRisks({
  market,
  impact,
  quoted,
  slippage,
}: {
  market: FirmMarket;
  impact: PriceImpact | undefined;
  quoted: boolean;
  slippage: string;
}): SwapRisks {
  if (!quoted) return {};
  const slip = parseFloat(slippage) || 0;
  return {
    impactPerc: impact && priceImpactLevel(impact.perc) === "high" ? impact.perc : undefined,
    unpriced: !!market.isPendle && swapReferencePrice(market) === undefined,
    slippage: isStableCollateral(market) && slip > STABLE_SLIPPAGE_CONFIRM_PERC ? slip : undefined,
  };
}

/**
 * The user's confirmation of a swap's `swapRisks`, holding only for what they
 * confirmed: a price impact more than IMPACT_RECONFIRM_POINTS worse, a higher
 * slippage, or a newly unmeasurable impact asks again, and so does anything once
 * there's been nothing to confirm (another swap). `ok` when it can be sent.
 */
export function useSwapRiskConfirmation(risks: SwapRisks) {
  const [confirmed, setConfirmed] = useState<SwapRisks | null>(null);
  const needed = risks.impactPerc !== undefined || !!risks.unpriced || risks.slippage !== undefined;
  // nothing to confirm: forget what was, so the next risk is confirmed afresh
  if (!needed && confirmed) setConfirmed(null);
  const covers =
    !!confirmed &&
    (risks.impactPerc === undefined ||
      (confirmed.impactPerc !== undefined && risks.impactPerc >= confirmed.impactPerc - IMPACT_RECONFIRM_POINTS)) &&
    (!risks.unpriced || !!confirmed.unpriced) &&
    (risks.slippage === undefined || (confirmed.slippage !== undefined && risks.slippage <= confirmed.slippage));
  return {
    needed,
    ok: !needed || covers,
    checked: needed && covers,
    setChecked: (checked: boolean) => setConfirmed(checked ? risks : null),
  };
}

/** The checkbox a swap's `useSwapRiskConfirmation` waits for, saying what it accepts. */
export function SwapRiskConfirmation({
  risks,
  confirmation,
}: {
  risks: SwapRisks;
  confirmation: ReturnType<typeof useSwapRiskConfirmation>;
}) {
  if (!confirmation.needed) return null;
  const items: string[] = [];
  if (risks.impactPerc !== undefined) items.push(`a ${formatPriceImpactPerc(risks.impactPerc)} price impact on the swap`);
  if (risks.unpriced) {
    items.push("a price impact that can't be measured: Pendle's price for this PT is unavailable right now");
  }
  if (risks.slippage !== undefined) {
    items.push(
      `a ${risks.slippage}% max slippage: price moves, or bots trading just ahead of the swap, can take up to ${risks.slippage}% of it`,
    );
  }
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <input
        type="checkbox"
        checked={confirmation.checked}
        onChange={(e) => confirmation.setChecked(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-[var(--color-destructive)]"
      />
      {/* spans, not a list: a label only holds phrasing content */}
      <span>
        {items.length === 1 ? `I accept ${items[0]}.` : "I accept:"}
        {items.length > 1 &&
          items.map((item) => (
            <span key={item} className="mt-0.5 block pl-2">
              • {item}
            </span>
          ))}
      </span>
    </label>
  );
}

export { shortenNumber };
