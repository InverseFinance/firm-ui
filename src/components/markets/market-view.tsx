"use client";

import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { useMarket } from "@/hooks/use-markets";
import { useAccountPosition, useAccountDbr } from "@/hooks/use-account-position";
import { AssetIcon } from "@/components/markets/asset-icon";
import { BorrowForm } from "@/components/markets/borrow-form";
import { RewardsCard } from "@/components/markets/rewards-card";
import { GovCard } from "@/components/markets/gov-card";
import { ExtendLoanCard } from "@/components/markets/extend-loan-card";
import { CvxCrvPreferencesCard } from "@/components/markets/cvxcrv-preferences-card";
import { PriceChart } from "@/components/markets/price-chart";
import { ActivityCard } from "@/components/markets/activity-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { formatDollar, formatPercent, shortenNumber, formatRelativeDays } from "@/lib/format";

function KeyStat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 font-semibold tabular-nums">{value}</div>
    </div>
  );
}

export function MarketView({ marketName }: { marketName: string }) {
  const { market, isLoading } = useMarket(marketName);
  const { position, refetch } = useAccountPosition(market);
  const accountDbr = useAccountDbr();

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Skeleton className="mb-6 h-8 w-48" />
        <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
          <Skeleton className="h-[520px] w-full rounded-xl" />
          <Skeleton className="h-[520px] w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (!market) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-20 text-center sm:px-6">
        <h1 className="text-2xl font-semibold">Market not found</h1>
        <p className="mt-2 text-muted-foreground">
          We couldn&apos;t find a market called &ldquo;{marketName}&rdquo;.
        </p>
        <Button asChild className="mt-6">
          <Link href="/">Back to markets</Link>
        </Button>
      </div>
    );
  }

  const apy = market.supplyApy + (market.extraApy || 0);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <Link
        href="/"
        className="mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All markets
      </Link>

      <div className="mb-6 flex flex-wrap items-center gap-4">
        <AssetIcon market={market} size={48} />
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-semibold">{market.name}</h1>
            {market.badgeInfo && <Badge variant="secondary">{market.badgeInfo}</Badge>}
            {market.isPhasingOut && <Badge variant="muted">Phasing out</Badge>}
            {market.borrowPaused && !market.isPhasingOut && <Badge variant="warning">Borrow paused</Badge>}
          </div>
          <p className="text-sm text-muted-foreground">{market.collateralName || market.underlying?.name}</p>
        </div>
      </div>

      {market.isPhasingOut && (
        <div className="mb-6 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
          <p className="font-medium text-warning">This market is being phased out.</p>
          <p className="mt-1 text-muted-foreground">
            {market.phasingOutComment ||
              "Borrowing is disabled. You can still repay and withdraw to unwind your position."}
          </p>
          {market.phasingOutLink && (
            <a
              href={market.phasingOutLink}
              target="_blank"
              rel="noreferrer"
              className="mt-2 inline-flex items-center gap-1 text-primary hover:underline"
            >
              View governance proposal <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        <Card>
          <CardContent className="pt-6">
            <BorrowForm market={market} position={position} accountDbr={accountDbr} onDone={refetch} />
          </CardContent>
        </Card>

        <div className="space-y-6">
          {market.isInv && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">About INV staking &amp; DBR streaming</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm text-muted-foreground">
                {market.extraApy > 0 && (
                  <p>
                    DBR Rewards APR: <span className="font-medium text-foreground">{formatPercent(market.extraApy)}</span>
                  </p>
                )}
                {market.supplyApy > 0 && (
                  <p>
                    INV Staking APY: <span className="font-medium text-foreground">{formatPercent(market.supplyApy)}</span>
                  </p>
                )}
                <p>
                  INV stakers on FiRM are streamed DBR continuously — claimable below. DBR lets you
                  borrow DOLA for free or can be sold.
                </p>
              </CardContent>
            </Card>
          )}

          <ExtendLoanCard market={market} position={position} onDone={refetch} />
          {market.hasClaimableRewards && <RewardsCard market={market} escrow={position.escrow} />}
          {market.name === "cvxCRV" && <CvxCrvPreferencesCard market={market} escrow={position.escrow} />}
          {market.isGovTokenCollateral && <GovCard market={market} escrow={position.escrow} />}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Market overview</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-y-5">
              <KeyStat label="Oracle price" value={formatDollar(market.price, market.price < 10 ? 4 : 2)} />
              <KeyStat label="Collateral factor" value={formatPercent(market.collateralFactor * 100, 0)} />
              <KeyStat label="Total borrowed" value={`${shortenNumber(market.totalDebt, 2)} DOLA`} />
              <KeyStat label="Available to borrow" value={`${shortenNumber(market.leftToBorrow, 2)} DOLA`} />
              <KeyStat label="DOLA liquidity" value={`${shortenNumber(market.dolaLiquidity, 2)} DOLA`} />
              <KeyStat label="Min debt" value={`${shortenNumber(market.minDebt, 0)} DOLA`} />
              <KeyStat label={market.rewardTypeLabel || "Supply APY"} value={apy > 0 ? formatPercent(apy) : "—"} />
              <KeyStat label="Oracle type" value={market.oracleType} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your DBR</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-y-5">
              <KeyStat label="DBR balance" value={shortenNumber(accountDbr.balance, 2)} />
              <KeyStat label="Monthly burn" value={shortenNumber(accountDbr.monthlyBurn, 2)} />
              <KeyStat label="Runway left" value={formatRelativeDays(accountDbr.daysLeft)} />
              <KeyStat
                label="Depletion"
                value={accountDbr.expiryTimestamp ? new Date(accountDbr.expiryTimestamp).toLocaleDateString() : "—"}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      <div className="mt-6 space-y-6">
        <PriceChart market={market} />
        <ActivityCard market={market} />
      </div>
    </div>
  );
}
