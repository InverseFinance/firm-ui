"use client";

import { useState } from "react";
import { Gift } from "lucide-react";
import { useAccount } from "wagmi";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useMerklRewards, filterMerklRewardsByMarket } from "@/hooks/use-merkl";
import { txClaimMerklRewards } from "@/lib/merkl";
import type { MerklReward } from "@/lib/merkl";
import { formatDollar, shortenNumber } from "@/lib/format";

function TokenIcon({ icon, symbol }: { icon?: string; symbol: string }) {
  const [errored, setErrored] = useState(false);
  if (!icon || errored) {
    return (
      <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-[9px] font-semibold text-secondary-foreground">
        {symbol.slice(0, 3).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={icon}
      alt={symbol}
      width={24}
      height={24}
      onError={() => setErrored(true)}
      className="size-6 shrink-0 rounded-full bg-secondary object-contain"
    />
  );
}

function RewardRow({ reward }: { reward: MerklReward }) {
  return (
    <div className="flex items-center justify-between py-2 text-sm">
      <span className="flex items-center gap-2 font-medium">
        <TokenIcon icon={reward.icon || ICONS[reward.symbol]} symbol={reward.symbol} />
        {reward.symbol}
      </span>
      <span className="text-right tabular-nums">
        <span className="block">
          {shortenNumber(reward.claimable, 4)}
          {reward.price > 0 && (
            <span className="ml-2 text-muted-foreground">
              {formatDollar(reward.claimableUsd, 2)}
            </span>
          )}
        </span>
        {reward.pending > 0 && (
          <span className="block text-xs text-muted-foreground">
            +{shortenNumber(reward.pending, 4)} still being confirmed
          </span>
        )}
      </span>
    </div>
  );
}

const ICONS = {
  BOLD: 'https://assets.coingecko.com/coins/images/56069/standard/BOLD_logo.png?1748265087',
}

/**
 * Merkl borrow-incentive rewards for the connected account.
 *
 * Unlike `RewardsCard`, these don't live in the market's escrow: Merkl pays them
 * from its own Distributor against a merkle proof, so they're account-wide and
 * claiming is a separate transaction that doesn't touch the FiRM position.
 *
 * Pass a `market` to scope the card to one market's campaign; omit it for the
 * account-wide view on the dashboard.
 */
export function MerklRewardsCard({
  market,
  title,
}: {
  market?: FirmMarket;
  /** overrides the default heading — the dashboard labels each card */
  title?: string;
}) {
  const { isConnected } = useAccount();
  const { rewards: allRewards, isLoading, refetch } = useMerklRewards(isConnected);
  const { run, isPending } = useFirmAction(refetch);

  const scoped = market
    ? filterMerklRewardsByMarket(allRewards, market)
    : { rewards: allRewards, sharedWithOtherMarkets: false };
  const rewards = scoped.rewards;

  // Only render where a campaign is actually live: on a market page that's the
  // market's own flag, on the dashboard it's having something to show.
  if (market ? !market.hasMerklRewards : rewards.length === 0 && !isLoading) return null;

  const claimable = rewards.filter((r) => r.claimable > 0 && r.proofs.length > 0);
  const totalUsd = claimable.reduce((s, r) => s + r.claimableUsd, 0);
  const pendingUsd = rewards.reduce((s, r) => s + r.pendingUsd, 0);
  const hasClaimable = claimable.length > 0;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="flex items-center gap-2 text-base">
          <Gift className="size-4 text-primary" />
          {title ?? "Merkl Borrow Rewards"}
        </CardTitle>
        {hasClaimable && (
          <span className="text-sm font-semibold tabular-nums text-success">
            {formatDollar(totalUsd, 2)}
          </span>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!isConnected ? (
          <p className="text-sm text-muted-foreground">
            Connect your wallet to see the borrow rewards you&apos;ve earned here.
          </p>
        ) : isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : rewards.length === 0 ? (
          // An empty response is the normal state for hours after a borrow —
          // Merkl only exposes a reward once it lands in a computed root, so
          // "none" would be wrong here.
          <p className="text-sm text-muted-foreground">
            No rewards to claim yet. Merkl credits them a few hours after you borrow, and they
            keep accruing for as long as you carry debt while the campaign runs.
          </p>
        ) : (
          <>
            <div className="divide-y divide-border/60">
              {rewards.map((r) => (
                <RewardRow key={r.token} reward={r} />
              ))}
            </div>

            {scoped.sharedWithOtherMarkets && (
              <p className="text-xs text-muted-foreground">
                Merkl pays one balance per token across every campaign, so this amount may also
                cover rewards you earned in other markets.
              </p>
            )}

            {!hasClaimable && pendingUsd > 0 && (
              <p className="text-xs text-muted-foreground">
                {formatDollar(pendingUsd, 2)} is earned but not claimable yet — Merkl publishes
                rewards in batches, usually within a day.
              </p>
            )}

            <Button
              className="w-full"
              disabled={isPending || !hasClaimable}
              onClick={() => run("Claim Merkl rewards", () => txClaimMerklRewards(claimable))}
            >
              {isPending
                ? "Claiming…"
                : hasClaimable
                  ? "Claim rewards"
                  : "Nothing to claim yet"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
