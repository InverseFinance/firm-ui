"use client";

import { ArrowRight } from "lucide-react";
import type { FirmMarket, FirmPosition } from "@/types/firm";
import { calcNewHealth, getRiskLevel, RISK_COLORS, type HealthResult } from "@/lib/firm-math";
import { formatDollar, shortenNumber, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

function Stat({
  label,
  current,
  preview,
  changed,
}: {
  label: string;
  current: string;
  preview?: string;
  changed?: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="flex items-center gap-1.5 tabular-nums font-medium">
        {changed && preview ? (
          <>
            <span className="text-muted-foreground">{current}</span>
            <ArrowRight className="size-3 text-muted-foreground" />
            <span>{preview}</span>
          </>
        ) : (
          <span>{current}</span>
        )}
      </span>
    </div>
  );
}

function HealthBar({ perc }: { perc: number }) {
  const clamped = Math.max(0, Math.min(100, perc));
  const level = getRiskLevel(clamped);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Borrow limit used</span>
        <span className="font-medium tabular-nums" style={{ color: RISK_COLORS[level] }}>
          {formatPercent(100 - clamped, 1)}
        </span>
      </div>
      <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${100 - clamped}%`, backgroundColor: RISK_COLORS[level] }}
        />
      </div>
    </div>
  );
}

export function PositionSummary({
  market,
  position,
  depositsDelta = 0,
  debtDelta = 0,
}: {
  market: FirmMarket;
  position: FirmPosition;
  depositsDelta?: number;
  debtDelta?: number;
}) {
  const current: HealthResult = calcNewHealth(market, position.deposits, position.debt, 0, 0);
  const next: HealthResult = calcNewHealth(market, position.deposits, position.debt, depositsDelta, debtDelta);
  const changed = depositsDelta !== 0 || debtDelta !== 0;

  return (
    <div className="space-y-4">
      <HealthBar perc={changed ? next.newPerc : current.newPerc} />

      <div className="divide-y divide-border/60">
        <Stat
          label="Collateral"
          current={`${shortenNumber(position.deposits, 4)} ${market.name}`}
          preview={`${shortenNumber(next.newDeposits, 4)} ${market.name}`}
          changed={changed && depositsDelta !== 0}
        />
        <Stat
          label="Debt"
          current={`${shortenNumber(current.newDebt, 2)} DOLA`}
          preview={`${shortenNumber(next.newDebt, 2)} DOLA`}
          changed={changed && debtDelta !== 0}
        />
        <Stat
          label="Borrowing power"
          current={`${shortenNumber(current.newCreditLeft, 2)} DOLA`}
          preview={`${shortenNumber(next.newCreditLeft, 2)} DOLA`}
          changed={changed}
        />
        <Stat
          label="Liquidation price"
          current={current.newLiquidationPrice ? formatDollar(current.newLiquidationPrice, 4) : "—"}
          preview={next.newLiquidationPrice ? formatDollar(next.newLiquidationPrice, 4) : "—"}
          changed={changed}
        />
        <Stat label="Oracle price" current={formatDollar(market.price, market.price < 10 ? 4 : 2)} />
      </div>
    </div>
  );
}
