"use client";

import { Gift } from "lucide-react";
import type { PortfolioPosition } from "@/hooks/use-portfolio";
import { useRewardsPortfolio } from "@/hooks/use-rewards";
import { RewardsCard } from "@/components/markets/rewards-card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDollar } from "@/lib/format";

export function MyRewards({ positions }: { positions: PortfolioPosition[] }) {
  const { claimable, totalUsd, isLoading } = useRewardsPortfolio(positions);

  const hasRewardMarkets = positions.some((p) => p.market.hasClaimableRewards);
  if (!hasRewardMarkets) return null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Gift className="size-4" />
          </span>
          My Claimable Rewards
        </h2>
        {isLoading ? (
          <Skeleton className="h-7 w-24" />
        ) : (
          <div className="text-right">
            <div className="text-xs uppercase tracking-wide text-muted-foreground">Total claimable</div>
            <div className="text-lg font-semibold tabular-nums text-success">
              {formatDollar(totalUsd, 2)}
            </div>
          </div>
        )}
      </div>

      {isLoading ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      ) : claimable.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No claimable rewards at the moment, they&apos;ll show here once worth at least $0.1.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {claimable.map((r) => (
            <RewardsCard
              key={r.market.address}
              market={r.market}
              escrow={r.escrow}
              title={r.market.name}
            />
          ))}
        </div>
      )}
    </section>
  );
}
