"use client";

import { useState } from "react";
import { InfoTip } from "@/components/markets/info-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatDollar, shortenNumber } from "@/lib/format";

function Total({
  label,
  hint,
  isLoading,
  className,
  footer,
  children,
}: {
  label: string;
  hint: string;
  isLoading: boolean;
  className?: string;
  /** a line under the figure, once it's loaded */
  footer?: React.ReactNode;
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
      {footer && !isLoading && (
        <dd className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground sm:justify-end">{footer}</dd>
      )}
    </div>
  );
}

// Net value's options are on by default, and turning one off is remembered
const MARKET_PRICES_OFF_KEY = "firm-net-value-market-prices-off";
const DBR_OFF_KEY = "firm-net-value-dbr-off";

function useNetValueOption(offKey: string) {
  const [on, setOn] = useState(() => {
    try {
      return localStorage.getItem(offKey) !== "1";
    } catch {
      return true;
    }
  });
  const update = (next: boolean) => {
    setOn(next);
    try {
      if (next) localStorage.removeItem(offKey);
      else localStorage.setItem(offKey, "1");
    } catch {
      // not kept
    }
  };
  return [on, update] as const;
}

function Option({
  checked,
  onChange,
  hint,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** shown on hover */
  hint?: string;
  children: React.ReactNode;
}) {
  const option = (
    <label className="inline-flex cursor-pointer select-none items-center gap-1.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-3.5 accent-[var(--color-primary)]"
      />
      {children}
    </label>
  );
  if (!hint) return option;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{option}</TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-[17rem]">
        <p className="text-xs leading-relaxed">{hint}</p>
      </TooltipContent>
    </Tooltip>
  );
}

/** A link-styled button for a footer. */
function FooterLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer underline decoration-muted-foreground/30 underline-offset-2 transition-colors hover:text-foreground hover:decoration-foreground/50"
    >
      {children}
    </button>
  );
}

/** A Net value figure at market prices, and at oracle prices with DOLA at $1. */
export type NetValueBases = { market: number; oracle: number };

/** Headline figures beside the dashboard title: what the portfolio is worth, and earns per month. */
export function PortfolioTotals({
  netValue,
  marketPricesLoading,
  dbr,
  monthlyYield,
  isNet,
  dbrRef,
  isLoading,
}: {
  /** without the wallet's DBR, which is added unless turned off */
  netValue: NetValueBases;
  /** `netValue.market` still waits on DOLA's market price */
  marketPricesLoading: boolean;
  /** the wallet's DBR at its market price, negative for a deficit */
  dbr: { valueUsd: number; isLoading: boolean };
  monthlyYield: number;
  /** the FiRM part of the yield is net of the DBR burn (a DBR ref price is set) */
  isNet: boolean;
  /** the DBR reference price the net yield is worked out at, and how to set it: only when
   *  the FiRM positions earn a yield for it to net */
  dbrRef?: { price: number | null; onEdit: () => void };
  isLoading: boolean;
}) {
  const [marketPrices, setMarketPrices] = useNetValueOption(MARKET_PRICES_OFF_KEY);
  const [dbrIncluded, setDbrIncluded] = useNetValueOption(DBR_OFF_KEY);
  // no checkbox when both bases agree (no PTs, debt or DOLA held), unless it's off
  const showMarketPrices = !marketPrices || Math.abs(netValue.market - netValue.oracle) >= 1;
  // no checkbox for dust, or for DBR whose price isn't known
  const hasDbr = Math.abs(dbr.valueUsd) >= 1;
  const countsDbr = dbrIncluded && hasDbr;
  const shownNetValue = (marketPrices ? netValue.market : netValue.oracle) + (countsDbr ? dbr.valueUsd : 0);
  const netValueHint = `Your FiRM deposits minus your FiRM debt, plus your sDOLA, jrDOLA and sINV holdings${countsDbr ? ", claimable rewards and DBR" : " and claimable rewards"}.`;
  const yieldLabel = isNet ? "Monthly net yield" : "Monthly yield";
  return (
    <TooltipProvider delayDuration={200}>
      <dl className="flex flex-wrap gap-x-10 gap-y-4">
        <Total
          label="Net value"
          hint={netValueHint}
          // while a price or the DBR balance it needs is unknown, rather than show a wrong total
          isLoading={isLoading || (marketPrices && marketPricesLoading) || (dbrIncluded && dbr.isLoading)}
          // an underwater FiRM position can outweigh everything else
          className={cn(shownNetValue < 0 && "text-destructive")}
          footer={
            (showMarketPrices || hasDbr) && (
              <>
                {showMarketPrices && (
                  <Option
                    checked={marketPrices}
                    onChange={setMarketPrices}
                    hint="Use market prices for collaterals and DOLA when possible. If off then the protocol system prices will be used: oracle prices for collaterals and DOLA priced at $1."
                  >
                    Market prices
                  </Option>
                )}
                {hasDbr && (
                  <Option checked={dbrIncluded} onChange={setDbrIncluded}>
                    Include DBR ({formatDollar(dbr.valueUsd, 0)})
                  </Option>
                )}
              </>
            )
          }
        >
          {formatDollar(shownNetValue, 0)}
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
          footer={
            dbrRef &&
            (dbrRef.price ? (
              <span>
                DBR ref:{" "}
                <span className="font-medium text-foreground">{shortenNumber(dbrRef.price, 4, true)}</span>{" "}
                <FooterLink onClick={dbrRef.onEdit}>Update</FooterLink>
              </span>
            ) : (
              <FooterLink onClick={dbrRef.onEdit}>Set DBR ref for net-yield</FooterLink>
            ))
          }
        >
          {formatDollar(monthlyYield, 0)}
          <span className="text-base font-medium">/mo</span>
        </Total>
      </dl>
    </TooltipProvider>
  );
}
