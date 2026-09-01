"use client";

import { ArrowRight } from "lucide-react";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";
import { calcNewHealth, estimatedLeverage, getRiskLevel, RISK_COLORS, type HealthResult } from "@/lib/firm-math";
import { formatDollar, formatLeverage, shortenNumber, formatPercent, formatRelativeDays, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Skeleton } from "../ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

/** DBR runway (days) from a DBR balance and total DOLA debt. */
function runwayLabel(balance: number, totalDebt: number): string {
  const dailyBurn = totalDebt > 0 ? totalDebt / 365 : 0;
  if (dailyBurn <= 0) return "∞";
  const days = balance / dailyBurn;
  if (days <= 0) return "Out of DBR";
  return formatRelativeDays(days);
}

function Stat({
  label,
  current,
  preview,
  changed,
  isLoading = false,
  tooltip,
}: {
  label: string;
  current: string;
  preview?: string;
  changed?: boolean;
  isLoading?: boolean;
  tooltip?: string;
}) {
  const value = (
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
  );

  return (
    <div className="flex items-center justify-between py-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      {isLoading ? (
        <Skeleton className="h-3.5 w-16" />
      ) : tooltip ? (
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <span>{value}</span>
            </TooltipTrigger>
            <TooltipContent><p>{tooltip}</p></TooltipContent>
          </Tooltip>
        </TooltipProvider>
      ) : (
        value
      )}
    </div>
  );
}

function HealthBar({ perc, isLoading = false }: { perc: number, isLoading?: boolean }) {
  const clamped = Math.max(0, Math.min(100, perc));
  const level = getRiskLevel(clamped);
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-sm">
        <span className="text-muted-foreground">Borrow limit used</span>
        {
          isLoading ? null : <span className="font-medium tabular-nums" style={{ color: RISK_COLORS[level] }}>
            {formatPercent(100 - clamped, 2)}
          </span>
        }
      </div>
      {
        isLoading ? <Skeleton className="h-[10px] w-full" /> : <div className="h-2.5 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full rounded-full transition-all"
            style={{ width: `${100 - clamped}%`, backgroundColor: RISK_COLORS[level] }}
          />
        </div>
      }
    </div>
  );
}

export function PositionSummary({
  isLoading = false,
  market,
  position,
  depositsDelta = 0,
  debtDelta = 0,
  accountDbr,
  dbrBalanceDelta = 0,
}: {
  isLoading?: boolean;
  market: FirmMarket;
  position: FirmPosition;
  depositsDelta?: number;
  debtDelta?: number;
  /** account-wide DBR state, for the runway preview */
  accountDbr?: AccountDBR;
  /** DBR added to the balance by the action (e.g. auto-bought DBR) */
  dbrBalanceDelta?: number;
}) {
  const current: HealthResult = calcNewHealth(market, position.deposits, position.debt, 0, 0);
  const next: HealthResult = calcNewHealth(market, position.deposits, position.debt, depositsDelta, debtDelta);
  const changed = depositsDelta !== 0 || debtDelta !== 0;

  // Leveraged level: deposits ÷ equity, valued at the oracle price with DOLA at
  // $1 — the same basis as the Est. leverage columns, so a preview here and the
  // number in the positions table describe the same thing.
  const currentLevel = estimatedLeverage(current.newDeposits * (market.price || 0), current.newDebt);
  const nextLevel = estimatedLeverage(next.newDeposits * (market.price || 0), next.newDebt);

  // DBR runway preview: total debt (across markets) + balance shift by the action
  const newTotalDebt = accountDbr ? Math.max(0, accountDbr.debt + debtDelta) : 0;
  const showRunway = !!accountDbr && (accountDbr.debt > 0 || newTotalDebt > 0);
  const runwayChanged = changed || dbrBalanceDelta !== 0;

  return (
    <div className="space-y-4">
      <HealthBar isLoading={isLoading} perc={changed ? next.newPerc : current.newPerc} />

      <div className="divide-y divide-border/60">
        <Stat
          label="Collateral"
          isLoading={isLoading}
          current={`${shortenNumber(position.deposits, 4)} ${market.name}`}
          preview={`${shortenNumber(next.newDeposits, 4)} ${market.name}`}
          changed={changed && depositsDelta !== 0}
          tooltip={
            changed && depositsDelta !== 0
              ? `${formatNumber(position.deposits, 18)} → ${formatNumber(next.newDeposits, 18)} ${market.name}`
              : `${formatNumber(position.deposits, 18)} ${market.name}`
          }
        />
        <Stat
          isLoading={isLoading}
          label="Debt"
          current={`${shortenNumber(current.newDebt, 2)} DOLA`}
          preview={`${shortenNumber(next.newDebt, 2)} DOLA`}
          changed={changed && debtDelta !== 0}
          tooltip={
            changed && debtDelta !== 0
              ? `${formatNumber(current.newDebt, 18)} → ${formatNumber(next.newDebt, 18)} DOLA`
              : `${formatNumber(current.newDebt, 18)} DOLA`
          }
        />
        <Stat
          isLoading={isLoading}
          label="Est. leverage"
          current={formatLeverage(currentLevel)}
          preview={formatLeverage(nextLevel)}
          changed={changed && currentLevel !== nextLevel}
          tooltip="Deposits ÷ equity, where equity is deposits minus debt. 1x is unlevered."
        />
        {/* <Stat
          label="Borrowing power"
          current={`${shortenNumber(current.newCreditLeft, 2)} DOLA`}
          preview={`${shortenNumber(next.newCreditLeft, 2)} DOLA`}
          changed={changed}
        /> */}
        <Stat
          isLoading={isLoading}
          label="Liquidation price"
          current={current.newLiquidationPrice ? formatDollar(current.newLiquidationPrice, 4) : "—"}
          preview={next.newLiquidationPrice ? formatDollar(next.newLiquidationPrice, 4) : "—"}
          changed={changed}
        />
        {showRunway && accountDbr && (
          <Stat
            isLoading={isLoading}
            label="DBR runway"
            current={runwayLabel(accountDbr.balance, accountDbr.debt)}
            preview={runwayLabel(accountDbr.balance + dbrBalanceDelta, newTotalDebt)}
            changed={runwayChanged}
          />
        )}
        {/* <Stat label="Oracle price" current={formatDollar(market.price, market.price < 10 ? 4 : 2)} /> */}
      </div>
    </div>
  );
}
