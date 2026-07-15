"use client";

import { useEffect, useRef, useState } from "react";
import { TrendingUp, TrendingDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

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
  // local editable text so the user can type freely; auto-committed after
  // 500ms of inactivity, on blur, or on Enter
  const [text, setText] = useState(level.toFixed(2));
  useEffect(() => setText(level.toFixed(2)), [level]);
  const timerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  const commit = (val?: string) => {
    clearTimeout(timerRef.current);
    const v = parseFloat(val ?? text);
    if (isNaN(v)) {
      setText(level.toFixed(2));
      return;
    }
    onChange(Math.min(max, Math.max(min, v)));
  };

  const handleTextChange = (raw: string) => {
    if (raw !== "" && !/^\d*\.?\d*$/.test(raw)) return;
    setText(raw);
    clearTimeout(timerRef.current);
    if (raw !== "") {
      timerRef.current = setTimeout(() => commit(raw), 500);
    }
  };

  // cleanup on unmount
  useEffect(() => () => clearTimeout(timerRef.current), []);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Leverage</span>
        <div className="flex items-center gap-1">
          <Input
            inputMode="decimal"
            value={text}
            onChange={(e) => handleTextChange(e.target.value)}
            onBlur={() => commit()}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            }}
            className="h-7 w-16 px-2 text-right text-sm font-semibold tabular-nums text-primary"
            aria-label="Leverage level"
          />
          <span className="text-sm font-semibold text-primary">x</span>
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={0.05}
        value={level}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="w-full accent-[var(--color-primary)]"
      />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>{min.toFixed(2)}x</span>
        <span>{max.toFixed(2)}x</span>
      </div>
    </div>
  );
}

export function SlippageInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="text-muted-foreground">Max swap slippage</span>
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
}: {
  label: string;
  value: string;
  loading?: boolean;
}) {
  return (
    <div className="flex items-center justify-between text-xs text-muted-foreground">
      <span>{label}</span>
      {loading ? <Skeleton className="h-3.5 w-16" /> : <span className="tabular-nums">{value}</span>}
    </div>
  );
}

export { shortenNumber };
