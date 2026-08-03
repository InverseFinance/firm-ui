"use client";

import { useMemo } from "react";
import Link from "next/link";
import { HandCoins, Landmark, Wallet } from "lucide-react";
import { usePortfolio } from "@/hooks/use-portfolio";
import { PositionsPie, type PieSlice } from "@/components/dashboard/positions-pie";
import { MyRewards } from "@/components/dashboard/my-rewards";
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
  const { positions, isConnected, isLoading } = usePortfolio();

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

  if (!isConnected) {
    return (
      <EmptyState
        title="Connect your wallet"
        body="Connect to see your FiRM deposits, debt and claimable rewards in one place."
      />
    );
  }

  if (isLoading) {
    return (
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-96 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  if (positions.length === 0) {
    return (
      <EmptyState
        title="No positions yet"
        body="Deposit collateral in a FiRM market to start borrowing DOLA at a fixed rate."
        cta
      />
    );
  }

  return (
    <div className="space-y-10">
      <div className="grid gap-4 lg:grid-cols-2">
        <PositionsPie
          title="My Deposits"
          slices={depositSlices}
          isLoading={false}
          icon={Landmark}
          emptyLabel="You have no collateral deposited."
          valueLabel="Deposited value"
        />
        <PositionsPie
          title="My Debt"
          slices={debtSlices}
          isLoading={false}
          icon={HandCoins}
          emptyLabel="You have no debt."
          valueLabel="DOLA borrowed"
          isUsd={false}
        />
      </div>

      <MyRewards positions={positions} />
    </div>
  );
}
