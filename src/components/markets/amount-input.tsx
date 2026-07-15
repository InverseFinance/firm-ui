"use client";

import { formatUnits } from "viem";
import { Input } from "@/components/ui/input";
import { formatDollar } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ReactNode } from "react";

export function AmountInput({
  label,
  symbol,
  value,
  onChange,
  max,
  maxRaw,
  decimals = 18,
  maxLabel = "Max",
  balanceLabel,
  unitPriceUsd,
  labelAction,
  disabled,
}: {
  label: string | Element | ReactNode;
  symbol: string;
  value: string;
  onChange: (v: string) => void;
  max?: number;
  /** Exact on-chain max (bigint). When set, "Max" uses its full-precision value so the
   *  amount round-trips through parseUnits without overshooting the real balance. */
  maxRaw?: bigint;
  decimals?: number;
  maxLabel?: string;
  balanceLabel?: string;
  /** USD price per unit of `symbol`; shows the entered amount's USD value below */
  unitPriceUsd?: number;
  /** Optional control rendered next to the label (e.g. a Zap-in button). */
  labelAction?: React.ReactNode;
  disabled?: boolean;
}) {
  const amountNum = parseFloat(value) || 0;
  const showUsd = !!unitPriceUsd && unitPriceUsd > 0 && amountNum > 0;
  const setMax = () => onChange(maxRaw !== undefined ? formatUnits(maxRaw, decimals) : String(max));

  function handle(v: string) {
    // allow only a valid decimal number
    if (v === "" || /^\d*\.?\d*$/.test(v)) onChange(v);
  }
  return (
    <div className={cn("space-y-1.5", disabled && "opacity-60")}>
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-2 font-medium text-muted-foreground">
          {label}
          {labelAction}
        </span>
        {balanceLabel !== undefined && (
          <span className="text-muted-foreground">{balanceLabel}</span>
        )}
      </div>
      <div className="relative">
        <Input
          inputMode="decimal"
          placeholder="0.0"
          value={value}
          disabled={disabled}
          onChange={(e) => handle(e.target.value)}
          className="h-12 pr-28 text-lg tabular-nums"
        />
        <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-2">
          {((max !== undefined && max > 0) || (maxRaw !== undefined && maxRaw > 0n)) && (
            <button
              type="button"
              onClick={setMax}
              disabled={disabled}
              className="rounded-md bg-secondary px-2 py-1 text-xs font-medium text-secondary-foreground hover:bg-secondary/70"
            >
              {maxLabel}
            </button>
          )}
          <span className="text-sm font-medium text-muted-foreground">{symbol}</span>
        </div>
      </div>
      {showUsd && (
        <div className="text-right text-xs text-muted-foreground">
          ≈ {formatDollar(amountNum * unitPriceUsd!, 2)}
        </div>
      )}
    </div>
  );
}
