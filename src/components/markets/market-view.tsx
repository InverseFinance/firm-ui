"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Eraser,
  ExternalLink,
  Flame,
  Hourglass,
  Info,
  LogOut,
  Sparkles,
  Wallet,
} from "lucide-react";
import { useMarket, useDbrPrice } from "@/hooks/use-markets";
import { useAccountPosition, useAccountDbr } from "@/hooks/use-account-position";
import { useAleData } from "@/hooks/use-ale";
import { useMultisig } from "@/hooks/use-multisig";
import { supportsSafeLeverage } from "@/lib/firm-safe-leverage";
import { SellCollateralModal, type SellCollateralMode } from "@/components/markets/sell-collateral-modal";
import {
  activeMerklBorrowApr,
  effectiveBorrowApr,
  marketNetApy,
  marketSupplyApy,
  reachableMaxLeverage,
  theoreticalMaxLeverage,
} from "@/lib/firm-math";
import { isPtMatured } from "@/lib/markets";
import { cn } from "@/lib/utils";
import { AssetIcon } from "@/components/markets/asset-icon";
import { BorrowForm } from "@/components/markets/borrow-form";
import { DbrReminder } from "@/components/markets/dbr-reminder";
import { RewardsCard } from "@/components/markets/rewards-card";
import { MerklLink, merklEndsText } from "@/components/markets/merkl-badge";
import { useMerklRewardTokens } from "@/hooks/use-merkl";
import { MerklRewardsCard } from "@/components/markets/merkl-rewards-card";
import { GovCard } from "@/components/markets/gov-card";
import { ExtendLoanCard } from "@/components/markets/extend-loan-card";
import { CvxCrvPreferencesCard } from "@/components/markets/cvxcrv-preferences-card";
import { PriceChart } from "@/components/markets/price-chart";
import { ActivityCard } from "@/components/markets/activity-card";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDollar, formatPercent, shortenNumber, shortAddress, formatRelativeDays, smartShortNumber } from "@/lib/format";

function KeyStat({ label, value }: { label: string; value: React.ReactNode }) {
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
  const dbr = useDbrPrice();
  const dbrPriceDola = dbr?.priceDola ?? 0;
  const { aleData } = useAleData(market);
  // a Safe can't sign the ALE's permits, and sells in batched rounds where that works
  const { canSignPermits, isSafe } = useMultisig(market?.borrowController);
  const merklRewardTokens = useMerklRewardTokens(market);
  // the mode outlives the dialog closing, so its content doesn't swap mid-animation
  const [sellMode, setSellMode] = useState<SellCollateralMode>("exit");
  const [sellOpen, setSellOpen] = useState(false);
  const openSellModal = (mode: SellCollateralMode) => {
    setSellMode(mode);
    setSellOpen(true);
  };
  const [showMore, setShowMore] = useState(false);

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
          <Link href="/markets">Back to markets</Link>
        </Button>
      </div>
    );
  }

  const apy = marketSupplyApy(market);
  const theoreticalLev = theoreticalMaxLeverage(market.collateralFactor);
  const maxLev = reachableMaxLeverage(market);
  // a PT costs more than its oracle values it, which caps the leverage
  const ptLevCapped = maxLev < theoreticalLev - 0.05;
  const netApy = marketNetApy(market, dbrPriceDola, maxLev);
  // a live Merkl borrow incentive is a rebate on the fixed rate, so the headline
  // rate shows what a borrower actually pays
  const merklEndsAt = merklEndsText(market.merklCampaignEndTimestamp);
  const merklRewardNames = merklRewardTokens
    .map((t) => t.symbol)
    .filter(Boolean)
    .join(" and ");
  const merklBorrowApr = activeMerklBorrowApr(market);
  const grossBorrowApr = dbrPriceDola * 100;
  const netBorrowApr = effectiveBorrowApr(dbrPriceDola, merklBorrowApr);
  const hasBorrowRebate = merklBorrowApr > 0 && grossBorrowApr > 0;
  const hasLiquidity = market.leftToBorrow >= 1;
  const hasPoints = !!(market.points && market.points > 0);
  // a market not yet live reads as all zeros: its parameters aren't known until then
  const onceLive = (value: string) => (market.isComingSoon ? "—" : value);
  const isStable = !!market.underlying?.isStable;
  // one-click exit: only for ALE markets where the user actually has a position
  const canExit =
    !!aleData?.hasAleFeat &&
    !market.isLeverageComingSoon &&
    !market.isLeverageSuspended &&
    (canSignPermits || (isSafe && supportsSafeLeverage(market, aleData))) &&
    position.debt > 0 &&
    position.deposits > 0;

  return (
    <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-16 left-1/2 h-64 w-[38rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <Link
        href="/markets"
        className="relative mb-6 inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> All markets
      </Link>

      {/* <div className="relative mb-6 flex items-center gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
          <AlertTriangle className="size-4" />
        </span>
        <p className="text-warning">
          <span className="font-medium">This is a beta UI</span>
        </p>
      </div> */}

      <div className="relative mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <AssetIcon market={market} size={56} />
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-semibold tracking-tight">{market.name}</h1>
              {market.badgeInfo && !/phasing out/i.test(market.badgeInfo) && (
                <Badge variant="secondary">{market.badgeInfo}</Badge>
              )}
              {market.isPhasingOut && <Badge variant="muted">Phasing out</Badge>}
              {market.isComingSoon && <Badge>Borrowing soon</Badge>}
              {market.borrowPaused && !market.isPhasingOut && !market.isComingSoon && (
                <Badge variant="warning">Borrow paused</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {market.collateralName || market.underlying?.name}
            </p>
          </div>
        </div>
        <div className="text-right">
          {/* the rewards float with total borrowing, so the rate net of them isn't fixed */}
          <div className="text-xs uppercase tracking-wide text-muted-foreground">
            {merklBorrowApr > 0 ? "Rate" : "Fixed rate"}
          </div>
          {hasBorrowRebate ? (
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <div className="cursor-default">
                    <div className="flex items-baseline justify-end gap-2">
                      <span className="text-2xl font-semibold tabular-nums text-primary">
                        {netBorrowApr.toFixed(2)}%
                      </span>
                      <span className="text-sm tabular-nums text-muted-foreground line-through decoration-muted-foreground/60">
                        {grossBorrowApr.toFixed(2)}%
                      </span>
                    </div>
                    <div className="text-xs text-success">
                      after {formatPercent(merklBorrowApr)} borrow rewards
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="max-w-xs">
                  <p className="text-sm">
                    The DBR rate is {formatPercent(grossBorrowApr)}. Merkl is paying
                    {merklRewardNames ? ` ${merklRewardNames}` : ""} rewards
                    worth {formatPercent(merklBorrowApr)} a year on DOLA borrowed here, which brings
                    the effective cost to {formatPercent(netBorrowApr)}
                    {merklEndsAt ? ` until the campaign ${merklEndsAt}` : ""}. Rewards are claimed
                    from Merkl, so they don&apos;t pay down your debt on their own.
                  </p>
                  <MerklLink url={market.merklUrl} className="mt-1.5 text-sm" />
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          ) : (
            <div className="text-2xl font-semibold tabular-nums text-primary">
              {grossBorrowApr.toFixed(2)}%
            </div>
          )}
        </div>
      </div>

      {/* glanceable stat chips */}
      <div className="relative mb-6 flex flex-wrap items-center gap-2">
        {apy > 0 && (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-xs tabular-nums text-success">
                  {market.rewardTypeLabel || "Supply APY"}: <span className="font-bold">{formatPercent(apy)}</span>
                  {hasPoints && (
                    <>
                      {" + "}
                      {market.pointsImage && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={market.pointsImage} alt="" width={14} height={14} className="size-3.5 rounded-full" />
                      )}
                      <span className="font-bold">{Math.round(market.points!)}x</span>
                    </>
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">Yield, rewards and points if any of the underlying that benefits the user.</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {/* a matured PT can't be bought, so there's no leverage to advertise */}
        {hasLiquidity && !market.borrowPaused && !isPtMatured(market) && (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs tabular-nums",
                    netApy > 0 ? "bg-success/10 text-success" : "border border-border text-foreground",
                  )}
                >
                  {netApy > 0 ? (
                    <>
                      Net-yield at {maxLev.toFixed(1)}x: <span className="font-bold">{formatPercent(netApy)}</span>
                      {hasPoints && (
                        <>
                          {" + "}
                          {market.pointsImage && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={market.pointsImage} alt="" width={14} height={14} className="size-3.5 rounded-full" />
                          )}
                          <span className="font-bold">{Math.round(market.points! * maxLev)}x</span>
                        </>
                      )}
                    </>
                  ) : (
                    <>Long up to <span className="font-bold">x{maxLev.toFixed(1)}</span></>
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">
                  {netApy > 0
                    ? `Estimated Net-Yield after subtracting the DBR borrowing cost, at the maximum ${ptLevCapped ? "reachable" : "theoretical"} leverage (${maxLev.toFixed(1)}x).`
                    : `You can go long on the collateral up to ${maxLev.toFixed(1)}x.`}
                  {ptLevCapped &&
                    ` Under the collateral factor's ${theoreticalLev.toFixed(1)}x: the oracle values this PT below its price on Pendle, so each DOLA borrowed to buy it adds less borrowing power.`}
                  {" Counts DOLA at $1: below $1, each DOLA borrowed buys less collateral, so it comes out lower."}
                </p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}
        {!isStable && (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs tabular-nums text-muted-foreground">
                  CF <span className="font-bold text-foreground">{formatPercent(market.collateralFactor * 100, 0)}</span>
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">Collateral Factor — the percentage of your collateral value that can be borrowed as DOLA. Higher CF means more borrowing power.</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}

        {hasBorrowRebate && (
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-xs tabular-nums text-success">
                  {merklRewardTokens
                    .filter((t) => t.icon)
                    .slice(0, 3)
                    .map((t) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={t.icon}
                        src={t.icon}
                        alt={t.symbol ?? ""}
                        width={14}
                        height={14}
                        className="size-3.5 rounded-full"
                      />
                    ))}
                  Borrow reward: <span className="font-bold">{formatPercent(merklBorrowApr)}</span>
                  {merklEndsAt && (
                    <span className="font-normal text-success/70">· {merklEndsAt}</span>
                  )}
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">
                  Paid by Merkl on the DOLA you borrow here, not on your collateral — so it offsets
                  your borrowing cost and a more levered position earns more of it. The rate floats
                  as total borrowing changes. Claim them from the Merkl rewards card below.
                </p>
                <MerklLink url={market.merklUrl} className="mt-1.5 text-sm" />
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        )}

        {/* DOLA pills — inline on lg+, wraps to second line on smaller screens, right-aligned on lg */}
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/tokens/dola.png" alt="DOLA" width={16} height={16} className="size-4 rounded-full" />
                  <span className="font-bold text-foreground">{smartShortNumber(market.dolaLiquidity, 2)}</span> Liquidity
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">Total DOLA liquidity available in this market at the moment.</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/tokens/dola.png" alt="DOLA" width={16} height={16} className="size-4 rounded-full" />
                  <span className="font-bold text-foreground">{smartShortNumber(market.dailyLimit, 2)}</span>{" "}24H trailing limit
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">Maximum amount of DOLA that can be borrowed from this market in a 24-hour period. Resets linearly.</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          <TooltipProvider delayDuration={200}>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1.5 text-xs font-semibold tabular-nums text-muted-foreground">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/tokens/dola.png" alt="DOLA" width={16} height={16} className="size-4 rounded-full" />
                  <span className="font-bold text-foreground">{smartShortNumber(market.leftToBorrow, 2)}</span> Available now
                </span>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">
                <p className="text-sm">DOLA currently available to borrow from this market, taking into account liquidity, 24H trailing limit, and ceiling.</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </div>
      </div>

      {market.isComingSoon && (
        <div className="relative mb-6 flex items-start gap-3 rounded-xl border border-primary/30 bg-primary/10 p-4 text-sm">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
            <Hourglass className="size-4" />
          </span>
          <div>
            <p className="font-medium text-primary">Borrowing opens soon.</p>
            <p className="mt-1 text-muted-foreground">
              The governance proposal adding this market hasn&apos;t executed yet. You can already deposit:
              borrowing opens once it does.
            </p>
            {market.listingProposalLink && (
              <a
                href={market.listingProposalLink}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 text-primary hover:underline"
              >
                View governance proposal <ExternalLink className="size-3" />
              </a>
            )}
          </div>
        </div>
      )}

      {market.isPhasingOut && (
        <div className="relative mb-6 flex items-start gap-3 rounded-xl border border-warning/30 bg-warning/10 p-4 text-sm">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-warning/15 text-warning">
            <AlertTriangle className="size-4" />
          </span>
          <div>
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
        </div>
      )}

      <div className="relative grid gap-6 lg:grid-cols-[1.05fr_0.95fr] lg:items-start">
        <Card className="border-primary/25 shadow-[0_0_32px_-18px_var(--color-primary)]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Wallet className="size-4" />
              </span>
              Manage your position
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canExit && (
              <div className="grid gap-2 sm:grid-cols-2">
                <Button variant="outline" className="w-full gap-1.5" onClick={() => openSellModal("clearDebt")}>
                  <Eraser className="size-4" /> Sell &amp; clear debt
                </Button>
                <Button variant="outline" className="w-full gap-1.5" onClick={() => openSellModal("exit")}>
                  <LogOut className="size-4" /> Sell all &amp; exit position
                </Button>
              </div>
            )}
            <ErrorBoundary name="The position form" resetKeys={[market.address]}>
              <BorrowForm market={market} position={position} accountDbr={accountDbr} onDone={refetch} />
            </ErrorBoundary>
          </CardContent>
        </Card>

        <div className="space-y-6">
          {market.isInv && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Sparkles className="size-4" />
                  </span>
                  About INV staking &amp; DBR streaming
                </CardTitle>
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
                  INV stakers on FiRM are streamed DBR continuously, claimable below. DBR lets you
                  borrow DOLA for free or can be sold.
                </p>
              </CardContent>
            </Card>
          )}

          <ErrorBoundary name="Extend your loan" resetKeys={[market.address]}>
            <ExtendLoanCard market={market} position={position} onDone={refetch} />
          </ErrorBoundary>
          {market.hasClaimableRewards && (
            <ErrorBoundary name="Claimable rewards" resetKeys={[market.address]}>
              <RewardsCard market={market} escrow={position.escrow} />
            </ErrorBoundary>
          )}
          {/* stays up after a campaign ends: rewards earned during it remain
              claimable long after the rate stops accruing */}
          {market.hasMerklRewards && (
            <ErrorBoundary name="Merkl borrow rewards" resetKeys={[market.address]}>
              <MerklRewardsCard market={market} />
            </ErrorBoundary>
          )}
          {market.name === "cvxCRV" && (
            <ErrorBoundary name="Reward preferences" resetKeys={[market.address]}>
              <CvxCrvPreferencesCard market={market} escrow={position.escrow} />
            </ErrorBoundary>
          )}
          {market.isGovTokenCollateral && (
            <ErrorBoundary name="Governance rights" resetKeys={[market.address]}>
              <GovCard market={market} escrow={position.escrow} />
            </ErrorBoundary>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <BarChart3 className="size-4" />
                </span>
                Market overview
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="grid grid-cols-2 gap-y-5">
                <KeyStat label="Oracle price" value={onceLive(formatDollar(market.price, market.price < 10 ? 4 : 2))} />
                <KeyStat label="Collateral factor" value={onceLive(formatPercent(market.collateralFactor * 100, 0))} />
                <KeyStat label="Total borrowed" value={`${shortenNumber(market.totalDebt, 2)} DOLA`} />
                <KeyStat label="Available to borrow" value={`${shortenNumber(market.leftToBorrow, 2)} DOLA`} />
                <KeyStat label="DOLA liquidity" value={`${shortenNumber(market.dolaLiquidity, 2)} DOLA`} />
                <KeyStat label="Min debt" value={onceLive(`${shortenNumber(market.minDebt, 0)} DOLA`)} />
                <KeyStat label={market.rewardTypeLabel || "Supply APY"} value={apy > 0 ? formatPercent(apy) : "—"} />
                <KeyStat label="Oracle type" value={market.oracleType} />
              </div>

              {showMore && (
                <div className="space-y-5 border-t border-border pt-5">
                  <div className="grid grid-cols-2 gap-y-5">
                    <KeyStat label="Liquidation factor" value={onceLive(formatPercent(market.liquidationFactor * 100, 0))} />
                    <KeyStat label="Liquidation incentive" value={onceLive(formatPercent(market.liquidationIncentive * 100, 0))} />
                    <KeyStat label="Liquidation fee" value={onceLive(formatPercent(market.liquidationFee * 100, 0))} />
                    <KeyStat label="Replenishment incentive" value={onceLive(formatPercent(market.replenishmentIncentive * 100, 0))} />
                    <KeyStat label="Market Ceiling" value={onceLive(`${smartShortNumber(market.ceiling, 2)} DOLA`)} />
                    <KeyStat label="24H trailing limit" value={onceLive(`${smartShortNumber(market.dailyLimit, 2)} DOLA`)} />
                  </div>

                  <div className="space-y-3">
                    <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Contract Addresses</div>
                    <div className="space-y-2">
                      {[
                        { label: "Market", addr: market.address },
                        { label: "Price Feed", addr: market.oracleFeed },
                        { label: "Borrow Controller", addr: market.borrowController },
                        { label: "Collateral", addr: market.collateral },
                        { label: "Escrow Implementation", addr: market.escrowImplementation },
                      ]
                        .filter((c) => !!c.addr)
                        .map((c) => (
                          <div key={c.label} className="flex items-center justify-between text-sm">
                            <span className="text-muted-foreground">{c.label}</span>
                            <a
                              href={`https://etherscan.io/address/${c.addr}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {shortAddress(c.addr, 6)}
                              <ExternalLink className="size-3" />
                            </a>
                          </div>
                        ))}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowMore((v) => !v)}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                {showMore ? (
                  <>Show less <ChevronUp className="size-3.5" /></>
                ) : (
                  <>Show more <ChevronDown className="size-3.5" /></>
                )}
              </button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <Flame className="size-4" />
                </span>
                Your DBR
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-y-5">
              <KeyStat label="DBR balance" value={shortenNumber(accountDbr.balance, 2)} />
              <KeyStat label="Monthly burn" value={shortenNumber(accountDbr.monthlyBurn, 2)} />
              <KeyStat label="Runway left" value={formatRelativeDays(accountDbr.daysLeft)} />
              <KeyStat
                label="Depletion"
                value={
                  accountDbr.expiryTimestamp ? (
                    <DbrReminder
                      expiryTimestamp={accountDbr.expiryTimestamp}
                      label={new Date(accountDbr.expiryTimestamp).toLocaleDateString()}
                      nudge
                    />
                  ) : (
                    "—"
                  )
                }
              />
            </CardContent>
          </Card>
        </div>
      </div>

      {canExit && aleData && (
        // the dialog has a boundary of its own inside, this one covers its setup
        <ErrorBoundary name="Sell collateral" variant="inline" resetKeys={[market.address]} className="mt-6">
          <SellCollateralModal
            mode={sellMode}
            market={market}
            position={position}
            accountDbr={accountDbr}
            aleData={aleData}
            open={sellOpen}
            onOpenChange={setSellOpen}
            onDone={refetch}
          />
        </ErrorBoundary>
      )}

      <div className="mt-6 space-y-6">
        <ErrorBoundary name="Price chart" resetKeys={[market.address]}>
          <PriceChart market={market} />
        </ErrorBoundary>
        <ErrorBoundary name="My activity" resetKeys={[market.address]}>
          <ActivityCard market={market} />
        </ErrorBoundary>
      </div>
    </div>
  );
}
