"use client";

import Link from "next/link";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { usePortfolio } from "@/hooks/use-portfolio";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getRiskLevel, RISK_COLORS } from "@/lib/firm-math";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

export default function PositionsPage() {
  const { positions, totals, isConnected, isLoading } = usePortfolio();

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="mb-6 text-2xl font-semibold">My Positions</h1>

      {!isConnected ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 py-16 text-center">
            <p className="text-muted-foreground">Connect your wallet to view your FiRM positions.</p>
            <ConnectButton />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="mb-6 grid grid-cols-2 gap-3">
            <Card className="p-5">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Total Collateral</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">
                {isLoading ? <Skeleton className="h-7 w-24" /> : shortenNumber(totals.deposited, 2, true)}
              </div>
            </Card>
            <Card className="p-5">
              <div className="text-xs uppercase tracking-wide text-muted-foreground">Total Debt</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">
                {isLoading ? <Skeleton className="h-7 w-24" /> : `${shortenNumber(totals.borrowed, 2)} DOLA`}
              </div>
            </Card>
          </div>

          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
            </div>
          ) : positions.length === 0 ? (
            <Card>
              <CardContent className="py-16 text-center text-muted-foreground">
                You have no open positions yet.{" "}
                <Link href="/" className="text-primary hover:underline">
                  Explore markets
                </Link>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {positions.map((p) => {
                const level = getRiskLevel(p.perc);
                return (
                  <Link
                    key={p.market.address}
                    href={`/markets/${p.market.name}`}
                    className="grid grid-cols-2 items-center gap-2 rounded-xl border border-border/60 bg-card px-4 py-3.5 transition-colors hover:border-primary/40 hover:bg-accent/40 sm:grid-cols-[1.5fr_1fr_1fr_1fr]"
                  >
                    <div className="flex items-center gap-3">
                      <AssetIcon market={p.market} size={32} />
                      <span className="font-medium">{p.market.name}</span>
                    </div>
                    <div className="text-right sm:text-left">
                      <div className="text-xs text-muted-foreground sm:hidden">Collateral</div>
                      <div className="tabular-nums">{shortenNumber(p.deposits, 4)}</div>
                      <div className="text-xs text-muted-foreground">{formatDollar(p.depositsUsd, 2, true)}</div>
                    </div>
                    <div className="hidden sm:block">
                      <div className="tabular-nums">{shortenNumber(p.debt, 2)} DOLA</div>
                      {p.liquidationPrice && (
                        <div className="text-xs text-muted-foreground">
                          Liq. {formatDollar(p.liquidationPrice, 4)}
                        </div>
                      )}
                    </div>
                    <div className="text-right">
                      <span className="font-medium tabular-nums" style={{ color: RISK_COLORS[level] }}>
                        {formatPercent(100 - p.perc, 1)}
                      </span>
                      <div className="text-xs text-muted-foreground">limit used</div>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </>
      )}
    </div>
  );
}
