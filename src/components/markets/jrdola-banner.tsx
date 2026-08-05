"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Info } from "lucide-react";
import { useJdolaStaking } from "@/hooks/use-jdola";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDollar, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const JRDOLA_LOGO = "https://www.inverse.finance/assets/jrDOLA.png";

/** Info icon + tooltip. A <span> trigger (not a button) so it stays valid inside
 *  the banner's <Link>; preventDefault keeps a click on it from navigating. */
function StatTip({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            tabIndex={0}
            role="note"
            aria-label={`About ${label}`}
            onClick={(e) => e.preventDefault()}
            className="cursor-help rounded-full text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <Info className="size-3" />
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs p-0">
          <div className="space-y-2 px-3.5 py-3 normal-case tracking-normal">{children}</div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

function Stat({
  label,
  value,
  loading,
  accent,
  tip,
}: {
  label: string;
  value: string;
  loading: boolean;
  accent?: boolean;
  tip?: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        {label}
        {tip && <StatTip label={label}>{tip}</StatTip>}
      </div>
      {loading ? (
        <Skeleton className="mt-1 h-6 w-20" />
      ) : (
        <div className={cn("mt-0.5 text-xl font-semibold tabular-nums", accent && "text-success")}>
          {value}
        </div>
      )}
    </div>
  );
}

/**
 * Start of the next epoch — Thursday 00:00 UTC — rendered in the viewer's local
 * time. Computed after mount because it depends on the viewer's clock and
 * timezone, neither of which the prerendered HTML can know.
 */
function useNextEpochStart(): string | null {
  const [label, setLabel] = useState<string | null>(null);

  useEffect(() => {
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    // 4 = Thursday. Landing on 0 means today is Thursday and its 00:00 UTC has
    // already passed, so the next boundary is a week out.
    next.setUTCDate(next.getUTCDate() + (((4 - next.getUTCDay() + 7) % 7) || 7));
    setLabel(
      next.toLocaleString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        timeZoneName: "short",
      }),
    );
  }, []);

  return label;
}

function TipRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums font-medium text-foreground">{value}</span>
    </div>
  );
}

/** Horizontal jrDOLA teaser above the markets list — links to the jrDOLA page. */
export function JrDolaBanner() {
  const { totalApy, totalProjectedApy, apy, sDolaApy, tvlUsd, isLoading } = useJdolaStaking();
  const nextEpochStart = useNextEpochStart();

  return (
    <Card className="p-0 transition-colors hover:border-primary/30">
      <Link
        href="/jrdola"
        className="group flex flex-col gap-4 p-4 sm:p-5 md:flex-row md:items-center md:gap-6"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={JRDOLA_LOGO}
            alt=""
            width={40}
            height={40}
            className="size-10 shrink-0 rounded-full bg-secondary object-contain ring-1 ring-border/60"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold">jrDOLA</span>
              <span className="rounded-full bg-warning/10 px-2 py-0.5 text-[11px] font-semibold text-warning">
                Junior tranche
              </span>
            </div>
            <p className="mt-0.5 text-sm text-muted-foreground">
              Earn a boosted yield for standing in the junior tranche, the first-loss layer of DOLA.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-6 sm:gap-8 md:shrink-0">
          <Stat
            label="APY"
            value={formatPercent(totalApy)}
            loading={isLoading}
            accent
            tip={
              <>
                <p className="font-semibold text-foreground">Current APY</p>
                <p className="leading-relaxed text-muted-foreground">
                  The current APY at current supply until next next epoch
                </p>
                <div className="space-y-1 border-t border-border/60 pt-2">
                  <TipRow label="sDOLA APY" value={formatPercent(sDolaApy)} />
                  <TipRow label="jrDOLA boost" value={formatPercent(apy)} />
                </div>
              </>
            }
          />
          <Stat
            label="Projected APY"
            value={formatPercent(totalProjectedApy)}
            loading={isLoading}
            tip={
              <>
                <p className="font-semibold text-foreground">Projected APY</p>
                <p className="leading-relaxed text-muted-foreground">
                  Forward-looking estimate for the next epoch, based on current epoch's revenue.
                </p>
                {nextEpochStart && (
                  <p className="border-t border-border/60 pt-2 leading-relaxed text-muted-foreground">
                    The projected APY will become the current APY on{" "}
                    <span className="font-medium text-foreground">{nextEpochStart}</span>.
                  </p>
                )}
              </>
            }
          />
          <Stat label="TVL" value={formatDollar(tvlUsd, 2, true)} loading={isLoading} />
          <ChevronRight className="hidden size-5 shrink-0 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary sm:block" />
        </div>
      </Link>
    </Card>
  );
}
