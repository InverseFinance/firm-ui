"use client";

import { useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { ArrowUpRight, CheckCircle2, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { TokenIcon } from "@/components/markets/rewards-card";
import { useFirmAction } from "@/hooks/use-firm-actions";
import {
  closeMonolithStakeOffer,
  fetchMonolithStakingStats,
  getMonolithStakeOffer,
  getMonolithStaking,
  getServerMonolithStakeOffer,
  MONOLITH_DASHBOARD_URL,
  subscribeMonolithStakeOffer,
  txStakeOnMonolith,
  type MonolithStakeOffer,
  type MonolithStaking,
} from "@/lib/monolith";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

/**
 * After a claim pays a Monolith DAO's gov token (SWAN), suggests staking it there for a
 * share of the coin market's revenue, in one click or on Monolith's own page; after a
 * claim that staked it already (FiRM's claim helper), confirms it. Mounted once in the
 * root layout; `offerMonolithStake` opens it.
 */
export function MonolithStakeModal() {
  const { offer, open } = useSyncExternalStore(
    subscribeMonolithStakeOffer,
    getMonolithStakeOffer,
    getServerMonolithStakeOffer,
  );
  const staking = offer ? getMonolithStaking(offer.token) : undefined;

  return (
    <Dialog
      open={open && !!staking}
      onOpenChange={(next) => {
        if (!next) closeMonolithStakeOffer();
      }}
    >
      {offer && staking && <StakeOffer key={offer.id} offer={offer} staking={staking} />}
    </Dialog>
  );
}

// a gutter on phones, and scrolls rather than spilling off a short window
const CONTENT_CLASS = "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto";

/** An address to show: its name when it has one, shortened otherwise. */
export const recipientLabel = ({ address, name }: { address: string; name?: string }) =>
  name ?? `${address.slice(0, 6)}…${address.slice(-4)}`;

function MonolithLink({ url, label = "Open Monolith" }: { url: string; label?: string }) {
  return (
    <Button asChild variant="outline" className="w-full">
      <a href={url} target="_blank" rel="noopener noreferrer">
        {label} <ArrowUpRight />
      </a>
    </Button>
  );
}

function StakeOffer({ offer, staking }: { offer: MonolithStakeOffer; staking: MonolithStaking }) {
  const [staked, setStaked] = useState(!!offer.staked);
  const { run, isPending, waitingForSafe } = useFirmAction();
  const stats = useQuery({
    queryKey: ["monolith", "staking-stats", offer.token.toLowerCase()],
    queryFn: () => fetchMonolithStakingStats(offer.token),
    staleTime: 60_000,
  });

  const amount = Number(formatUnits(offer.amount, offer.decimals));
  const amountLabel = `${shortenNumber(amount, 2)} ${offer.symbol}`;
  const amountUsd = offer.price > 0 ? amount * offer.price : null;
  const apr = stats.data?.apr ?? null;
  const totalStaked = stats.data?.totalStaked ?? 0;
  // the stake joins the pool and dilutes the rate a little: what it would earn once in
  const yearlyUsd =
    apr !== null && amountUsd !== null && totalStaked > 0
      ? amountUsd * (apr / 100) * (totalStaked / (totalStaked + amount))
      : null;

  const stake = async () => {
    const hash = await run(`Stake ${offer.symbol}`, () => txStakeOnMonolith(offer.token, offer.amount), {
      needPoaFirst: true,
    });
    if (hash) setStaked(true);
  };

  if (staked) {
    return (
      <DialogContent className={CONTENT_CLASS}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-success/10 text-success">
              <CheckCircle2 className="size-4" />
            </span>
            {amountLabel} staked{offer.recipient && ` for ${recipientLabel(offer.recipient)}`}
          </DialogTitle>
          <DialogDescription>
            {offer.recipient ? (
              <>
                The {staking.stakedSymbol} went to {recipientLabel(offer.recipient)}. It earns {staking.coinSymbol} from
                the market&apos;s next revenue distribution on, and only that address can claim it, delegate its votes
                or unstake it on Monolith.
              </>
            ) : (
              <>
                Your {staking.stakedSymbol} earns {staking.coinSymbol} from the market&apos;s next revenue distribution
                on. Claim it, delegate your votes or unstake on Monolith.
              </>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <DialogClose asChild>
            <Button className="w-full">Done</Button>
          </DialogClose>
          {/* it shows the connected wallet's positions: another address's stake shows once that one connects */}
          <MonolithLink
            url={MONOLITH_DASHBOARD_URL}
            label={offer.recipient ? "Open the Monolith dashboard" : "Open your Monolith dashboard"}
          />
        </div>
      </DialogContent>
    );
  }

  return (
    <DialogContent className={CONTENT_CLASS}>
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <TokenIcon image={offer.image} symbol={offer.symbol} />
          Stake your {offer.symbol}
        </DialogTitle>
        <DialogDescription>
          You claimed {amountLabel}
          {amountUsd !== null && ` (${formatDollar(amountUsd, 2)})`}. Stake it on Monolith for a share of
          the {staking.coinSymbol} market&apos;s revenue, paid in {staking.coinSymbol}.
        </DialogDescription>
      </DialogHeader>

      <div className="rounded-xl border border-success/25 bg-success/5 p-4">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-xs text-muted-foreground">Staking APR</div>
            {stats.isLoading ? (
              <Skeleton className="mt-1 h-9 w-28" />
            ) : (
              <div className="text-3xl font-semibold tabular-nums text-success">
                {apr !== null ? formatPercent(apr) : "—"}
              </div>
            )}
          </div>
          {yearlyUsd !== null && (
            <div className="text-right">
              <div className="text-xs text-muted-foreground">On your {offer.symbol}</div>
              <div className="text-sm font-semibold tabular-nums">≈ {shortenNumber(yearlyUsd, 2, true)} a year</div>
            </div>
          )}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          {stats.isLoading || apr !== null
            ? "Monolith's estimate, at the market's current revenue."
            : "Monolith's APR is unavailable right now."}
        </p>
      </div>

      <div className="space-y-2">
        <Button className="w-full" size="lg" disabled={isPending} onClick={stake}>
          {isPending ? (
            <>
              <Loader2 className="animate-spin" /> {waitingForSafe ? "Waiting for your Safe…" : "Staking…"}
            </>
          ) : (
            `Stake ${amountLabel}`
          )}
        </Button>
        <MonolithLink url={staking.url} />
      </div>
    </DialogContent>
  );
}
