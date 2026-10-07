"use client";

import { InfoTip } from "@/components/markets/info-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatDollar } from "@/lib/format";

function Total({
  label,
  hint,
  isLoading,
  className,
  children,
}: {
  label: string;
  hint: string;
  isLoading: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1 sm:text-right">
      <dt className="flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-muted-foreground sm:justify-end">
        {label}
        <InfoTip label={label} hint={hint} />
      </dt>
      <dd className={cn("text-2xl font-semibold tabular-nums sm:text-3xl", className)}>
        {isLoading ? <Skeleton className="h-8 w-36 sm:ml-auto sm:h-9" /> : children}
      </dd>
    </div>
  );
}

/** Headline figures beside the dashboard title: what the portfolio is worth, and earns per month. */
export function PortfolioTotals({
  netValue,
  monthlyYield,
  isNet,
  isLoading,
}: {
  netValue: number;
  monthlyYield: number;
  /** the FiRM part of the yield is net of the DBR burn (a DBR ref price is set) */
  isNet: boolean;
  isLoading: boolean;
}) {
  const yieldLabel = isNet ? "Monthly net yield" : "Monthly yield";
  return (
    <TooltipProvider delayDuration={200}>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        <Total
          label="Net value"
          hint="Your FiRM deposits minus your FiRM debt, plus your sDOLA, jrDOLA and sINV holdings and claimable rewards, at current prices. Debt counts DOLA at $1."
          isLoading={isLoading}
          // an underwater FiRM position can outweigh everything else
          className={cn(netValue < 0 && "text-destructive")}
        >
          {formatDollar(netValue, 0)}
        </Total>
        <Total
          label={yieldLabel}
          hint={
            isNet
              ? "Estimated at current yields and prices: what your FiRM deposits earn minus the DBR burn at your reference price, plus what your sDOLA, jrDOLA and sINV earn."
              : "Estimated at current yields and prices: what your FiRM deposits earn plus what your sDOLA, jrDOLA and sINV earn. FiRM borrowing costs aren't deducted."
          }
          isLoading={isLoading}
          className={cn(monthlyYield > 0 && "text-success", monthlyYield < 0 && "text-destructive")}
        >
          {formatDollar(monthlyYield, 0)}
          <span className="text-base font-medium">/mo</span>
        </Total>
      </dl>
    </TooltipProvider>
  );
}
