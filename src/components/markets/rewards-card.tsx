"use client";

import { useState } from "react";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { Gift } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarketRewards } from "@/hooks/use-rewards";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { fetchClaimedAmount, txClaimRewards } from "@/lib/rewards";
import { getMonolithStaking, offerMonolithStake } from "@/lib/monolith";
import { formatDollar, shortenNumber } from "@/lib/format";

export function TokenIcon({ image, symbol }: { image?: string; symbol: string }) {
  const [errored, setErrored] = useState(false);
  if (!image || errored) {
    return (
      <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold text-secondary-foreground">
        {symbol.slice(0, 3).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={image}
      alt={symbol}
      width={24}
      height={24}
      onError={() => setErrored(true)}
      className="size-6 shrink-0 rounded-full bg-secondary object-contain"
    />
  );
}

export function RewardsCard({
  market,
  escrow,
  title,
}: {
  market: FirmMarket;
  escrow: Address | null;
  /** overrides the default heading — the dashboard labels each card by market */
  title?: string;
}) {
  const { address: account } = useAccount();
  const { rewards, extraRewardPools, totalUsd, isLoading, refetch } = useMarketRewards(market, escrow);
  const { run, isPending } = useFirmAction(refetch);

  if (!market.hasClaimableRewards) return null;

  const visible = rewards.filter((r) => r.balanceUsd >= 0.1 || (!r.price && r.balance > 0));
  const hasClaimable = visible.length > 0 && totalUsd > 0.001;

  const claim = async (escrowAddress: Address) => {
    // what's listed gets claimed: merkle-paid rewards from their distributor, the rest via the escrow
    const merkleClaims = visible.flatMap((r) => (r.merkle ? [r.merkle] : []));
    const viaEscrow = visible.some((r) => !r.merkle);
    const hash = await run("Claim rewards", () =>
      txClaimRewards(market, escrowAddress, { extraRewardPools, merkleClaims, viaEscrow }),
    );
    // a claimed Monolith DAO token (SWAN) can be staked there for a share of its market's revenue
    const stakeable = visible.find((r) => getMonolithStaking(r.token));
    if (!hash || !stakeable || !account) return;
    // the exact amount paid, which has grown a little since the read the card shows
    const amount = await fetchClaimedAmount(hash, stakeable.token, account).catch(() => stakeable.raw);
    if (amount <= 0n) return;
    offerMonolithStake({
      id: hash,
      token: stakeable.token,
      symbol: stakeable.symbol,
      decimals: stakeable.decimals,
      image: stakeable.image,
      price: stakeable.price,
      amount,
    });
  };

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Gift className="size-4 text-primary" />
          {title ?? (market.isInv ? "DBR Rewards" : "Claimable Rewards")}
        </CardTitle>
        {hasClaimable && (
          <span className="text-sm font-semibold tabular-nums text-success">
            {formatDollar(totalUsd, 2)}
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!escrow ? (
          <p className="text-sm text-muted-foreground">
            This market has rewards but you don&apos;t have a position in it yet.
          </p>
        ) : isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : !hasClaimable ? (
          <p className="text-sm text-muted-foreground">
            No claimable rewards at the moment, they&apos;ll show here once worth at least $0.1.
          </p>
        ) : (
          <>
            <div className="divide-y divide-border/60">
              {visible.map((r) => (
                <div key={r.merkle ? `${r.token}-merkle` : r.token} className="flex items-center justify-between py-2 text-sm">
                  <span className="flex items-center gap-2 font-medium">
                    <TokenIcon image={r.image} symbol={r.symbol} />
                    {r.symbol}
                  </span>
                  <span className="tabular-nums">
                    {shortenNumber(r.balance, 4)}
                    {r.price > 0 && (
                      <span className="ml-2 text-muted-foreground">{formatDollar(r.balanceUsd, 2)}</span>
                    )}
                  </span>
                </div>
              ))}
            </div>
            <Button
              className="w-full"
              disabled={isPending}
              onClick={() => claim(escrow)}
            >
              {isPending ? "Claiming…" : "Claim rewards"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
