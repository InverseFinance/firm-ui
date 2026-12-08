"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { HandCoins, Landmark, Vault, Wallet } from "lucide-react";
import { usePortfolio } from "@/hooks/use-portfolio";
import { useAccountDbr } from "@/hooks/use-account-position";
import { useDbrPriceQuery, useDolaMarketPrice } from "@/hooks/use-markets";
import { useRewardsPortfolio } from "@/hooks/use-rewards";
import { useStakingPositions } from "@/hooks/use-staking-positions";
import { PositionsPie, type PieSlice } from "@/components/dashboard/positions-pie";
import { MyRewards } from "@/components/dashboard/my-rewards";
import { MyStaking } from "@/components/dashboard/my-staking";
import { PortfolioTotals } from "@/components/dashboard/portfolio-totals";
import { SectionTitle } from "@/components/dashboard/section-title";
import { DbrRunwayCard } from "@/components/markets/dbr-runway-card";
import { YieldPill } from "@/components/markets/yield-pill";
import {
  DbrRefPriceDialog,
  YieldBreakdownDialog,
  buildYieldRows,
  useDbrRefPrice,
} from "@/components/markets/yield-breakdown-dialog";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

function EmptyState({ title, body, cta }: { title: string; body: string; cta?: boolean }) {
  return (
    <Card className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
        <Wallet className="size-5" />
      </span>
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{body}</p>
      {cta && (
        <Button asChild className="mt-1">
          <Link href="/markets">Browse markets</Link>
        </Button>
      )}
    </Card>
  );
}

export function DashboardView() {
  const { address } = useAccount();
  const { positions, totals, isConnected, isLoading } = usePortfolio();
  const accountDbr = useAccountDbr();
  const staking = useStakingPositions();
  const rewards = useRewardsPortfolio(positions);
  const dbrPriceQuery = useDbrPriceQuery();
  const dbrPriceUsd = dbrPriceQuery.data?.priceUsd ?? 0;
  const dolaPrice = useDolaMarketPrice();
  const { dbrRefPrice, saveDbrRefPrice } = useDbrRefPrice(address);
  const [yieldDialogOpen, setYieldDialogOpen] = useState(false);
  const [refPriceDialogOpen, setRefPriceDialogOpen] = useState(false);

  const { depositSlices, debtSlices } = useMemo(() => {
    const sorted = (slices: PieSlice[]) => slices.sort((a, b) => b.value - a.value);
    return {
      depositSlices: sorted(
        positions
          .filter((p) => p.depositsUsd > 0)
          .map((p) => ({ name: p.market.name, value: p.depositsUsd, position: p })),
      ),
      // debt is DOLA-denominated, so the DOLA amount is already the dollar amount
      debtSlices: sorted(
        positions
          .filter((p) => p.debt > 0)
          .map((p) => ({ name: p.market.name, value: p.debt, position: p })),
      ),
    };
  }, [positions]);

  // same dust floor and yield math as My Isolated Positions on /markets, so the two pages agree
  const yieldPositions = useMemo(() => positions.filter((p) => p.depositsUsd >= 1), [positions]);
  const firmYield = useMemo(() => {
    const rows = buildYieldRows(yieldPositions, dbrRefPrice);
    return {
      gross: rows.reduce((s, r) => s + r.monthlyUsdYield, 0),
      net: rows.reduce((s, r) => s + r.monthlyNetUsdYield, 0),
    };
  }, [yieldPositions, dbrRefPrice]);
  const hasYield = firmYield.gross > 0;
  // with a DBR ref price the pill turns into the net yield, and the headline total follows it
  const isNet = hasYield && !!dbrRefPrice;
  const firmMonthlyYield = !hasYield ? 0 : isNet ? firmYield.net : firmYield.gross;

  const hasFirm = positions.length > 0;
  // a wallet without FiRM positions may still hold vault shares, so wait for those before calling it empty
  const loading = isLoading || (!hasFirm && staking.isLoading);
  const isEmpty = !loading && !hasFirm && staking.positions.length === 0;

  let body: React.ReactNode;
  if (!isConnected) {
    body = (
      <EmptyState
        title="Connect your wallet"
        body="Connect to see your FiRM deposits, debt and claimable rewards in one place."
      />
    );
  } else if (loading) {
    body = (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  } else if (isEmpty) {
    body = (
      <EmptyState
        title="No positions yet"
        body="Deposit collateral in a FiRM market to start borrowing DOLA at a fixed rate."
        cta
      />
    );
  } else {
    body = (
      <div className="space-y-10">
        {hasFirm && (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <SectionTitle icon={Vault}>My FiRM Positions</SectionTitle>
              {hasYield && (
                <YieldPill
                  net={isNet}
                  label={isNet ? "Net Yield:" : "Yield:"}
                  value={firmMonthlyYield}
                  onClick={() => setYieldDialogOpen(true)}
                />
              )}
            </div>

            <ErrorBoundary name="My DBR Runway">
              <DbrRunwayCard dbr={accountDbr} />
            </ErrorBoundary>

            <div className="grid gap-4 lg:grid-cols-2">
              <ErrorBoundary name="My Deposits">
                <PositionsPie
                  title="My Deposits"
                  slices={depositSlices}
                  isLoading={false}
                  icon={Landmark}
                  emptyLabel="You have no collateral deposited."
                  valueLabel="Deposited value"
                />
              </ErrorBoundary>
              <ErrorBoundary name="My Debt">
                <PositionsPie
                  title="My Debt"
                  slices={debtSlices}
                  isLoading={false}
                  icon={HandCoins}
                  emptyLabel="You have no debt."
                  valueLabel="DOLA borrowed"
                  isUsd={false}
                />
              </ErrorBoundary>
            </div>

            {/* its rows are computed even while closed, so a crash shows up here */}
            <ErrorBoundary name="The yield breakdown" variant="inline">
              <YieldBreakdownDialog
                open={yieldDialogOpen}
                onOpenChange={setYieldDialogOpen}
                positions={yieldPositions}
                dbrRefPrice={dbrRefPrice}
                liveDbrPrice={dbrPriceUsd}
                onSaveDbrRefPrice={saveDbrRefPrice}
              />
            </ErrorBoundary>
          </section>
        )}

        <ErrorBoundary name="My Staking">
          <MyStaking positions={staking.positions} />
        </ErrorBoundary>

        {hasFirm ? (
          <ErrorBoundary name="My Claimable Rewards">
            <MyRewards positions={positions} />
          </ErrorBoundary>
        ) : (
          <EmptyState
            title="No FiRM positions yet"
            body="Deposit collateral in a FiRM market to start borrowing DOLA at a fixed rate."
            cta
          />
        )}
      </div>
    );
  }

  return (
    <>
      {/* the title row carries the portfolio totals, so it lives here rather than in the page */}
      <section className="relative mb-10 flex flex-wrap items-end justify-between gap-x-10 gap-y-6">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-widest text-primary">Your FiRM portfolio</p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Dashboard</h1>
        </div>
        {isConnected && !isEmpty && (
          <ErrorBoundary name="Portfolio totals" variant="inline">
            <PortfolioTotals
              // at market prices, deposits at `depositsValueUsd` (a Pendle PT at Pendle's price)
              // and DOLA, debt included, at its market price; else at the oracle price with DOLA
              // at $1, as the pies count them (they sit beside the liquidation price)
              netValue={{
                market:
                  totals.depositsValue -
                  totals.borrowed * (dolaPrice.price ?? 1) +
                  staking.totalUsd +
                  rewards.totalUsd,
                oracle:
                  totals.deposited - totals.borrowed + staking.totalUsdDolaAtPeg + rewards.totalUsdDolaAtPeg,
              }}
              marketPricesLoading={dolaPrice.isLoading}
              // signed: a deficit counts against it
              dbr={{
                valueUsd: accountDbr.balance * dbrPriceUsd,
                isLoading: accountDbr.isLoading || dbrPriceQuery.isLoading,
              }}
              monthlyYield={firmMonthlyYield + staking.totalMonthlyYieldUsd}
              isNet={isNet}
              // as on /markets, offered once there's a FiRM yield for the DBR cost to be netted from
              dbrRef={hasYield ? { price: dbrRefPrice, onEdit: () => setRefPriceDialogOpen(true) } : undefined}
              isLoading={loading || staking.isLoading || rewards.isLoading}
            />
            <DbrRefPriceDialog
              open={refPriceDialogOpen}
              onOpenChange={setRefPriceDialogOpen}
              currentRefPrice={dbrRefPrice}
              liveDbrPrice={dbrPriceUsd}
              onSave={saveDbrRefPrice}
            />
          </ErrorBoundary>
        )}
      </section>

      <section className="relative">{body}</section>
    </>
  );
}
