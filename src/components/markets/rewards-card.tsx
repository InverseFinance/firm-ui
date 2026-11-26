"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Address, Hash } from "viem";
import { useAccount } from "wagmi";
import { Gift } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarketRewards, type PricedReward } from "@/hooks/use-rewards";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useCanBatch } from "@/hooks/use-multisig";
import { fetchClaimedAmount, txClaimRewards } from "@/lib/rewards";
import { fetchMonolithStakingStats, getMonolithStaking, offerMonolithStake } from "@/lib/monolith";
import {
  claimHelperOptions,
  fetchClaimHelperState,
  fetchVaultApy,
  startClaimFlow,
  txClaimAndCompound,
  txClaimAndStake,
} from "@/lib/claim-helper";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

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
  // a staking-rewards escrow's reward (sSwanUSD's SWAN), which FiRM's claim helper can
  // also stake or put in a vault as it claims it
  const helperOptions = claimHelperOptions(market);
  const helperReward = helperOptions
    ? visible.find((r) => r.token.toLowerCase() === market.stakingRewardsToken?.toLowerCase())
    : undefined;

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
            {helperOptions && helperReward ? (
              <ClaimDestinations
                market={market}
                escrow={escrow}
                reward={helperReward}
                options={helperOptions}
                run={run}
                isPending={isPending}
                claimToWallet={() => claim(escrow)}
              />
            ) : (
              <Button className="w-full" disabled={isPending} onClick={() => claim(escrow)}>
                {isPending ? "Claiming…" : "Claim rewards"}
              </Button>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

type Destination = "stake" | "vault" | "wallet";

/** What an option earns, in %: null when its source has no figure. */
type Rate = { value: number | null; kind: string; loading: boolean; basis: string };

function RateBadge({ rate }: { rate: Rate }) {
  return (
    <span className="shrink-0 text-right" title={rate.basis}>
      {rate.loading ? (
        <Skeleton className="ml-auto h-5 w-14" />
      ) : (
        <span className={cn("block text-base font-semibold leading-tight tabular-nums", rate.value !== null ? "text-success" : "text-muted-foreground")}>
          {rate.value !== null ? formatPercent(rate.value) : "—"}
        </span>
      )}
      <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{rate.kind}</span>
    </span>
  );
}

/**
 * Where a staking-rewards escrow's reward goes as it's claimed: staked on its Monolith
 * DAO or deposited in its Yearn vault through FiRM's claim helper, in one transaction,
 * or simply sent to the wallet. The staked tokens or vault shares go to the borrower.
 */
function ClaimDestinations({
  market,
  escrow,
  reward,
  options,
  run,
  isPending,
  claimToWallet,
}: {
  market: FirmMarket;
  escrow: Address;
  reward: PricedReward;
  options: NonNullable<ReturnType<typeof claimHelperOptions>>;
  run: (label: string, action: () => Promise<Hash>) => Promise<Hash | undefined>;
  isPending: boolean;
  claimToWallet: () => void;
}) {
  const { address: account } = useAccount();
  const canBatch = useCanBatch();
  const { stake, vault } = options;
  const [choice, setChoice] = useState<Destination>(stake ? "stake" : vault ? "vault" : "wallet");
  // whether the escrow lets the helper claim yet
  const helper = useQuery({
    queryKey: ["firm", "claim-helper", escrow, reward.raw.toString()],
    queryFn: () => fetchClaimHelperState(escrow, reward.raw),
    staleTime: 30_000,
  });
  // what each option earns: Monolith's staking APR (shared with the stake offer's
  // modal) and the Yearn vault's APY
  const stakingStats = useQuery({
    queryKey: ["monolith", "staking-stats", reward.token.toLowerCase()],
    queryFn: () => fetchMonolithStakingStats(reward.token),
    enabled: !!stake,
    staleTime: 60_000,
  });
  const vaultApy = useQuery({
    queryKey: ["yearn", "vault-apy", vault?.vault],
    queryFn: () => fetchVaultApy(vault!.vault),
    enabled: !!vault,
    staleTime: 10 * 60_000,
  });

  const amount = shortenNumber(reward.balance, 2);
  const choices: { id: Destination; title: string; detail: string; rate?: Rate }[] = [
    ...(stake
      ? [{
          id: "stake" as const,
          title: `Stake for ${stake.stakedSymbol}`,
          detail: `On Monolith, for a share of the ${stake.coinSymbol} market's revenue`,
          rate: {
            value: stakingStats.data?.apr ?? null,
            kind: "APR",
            loading: stakingStats.isLoading,
            basis: "Monolith's estimate, at the market's current revenue",
          },
        }]
      : []),
    ...(vault
      ? [{
          id: "vault" as const,
          title: `Deposit in Yearn's ${reward.symbol} vault`,
          detail: `Yearn stakes it on Monolith and compounds the revenue into more ${reward.symbol}`,
          rate: {
            value: vaultApy.data?.apy ?? null,
            kind: vaultApy.data?.estimated === false ? "APY" : "Est. APY",
            loading: vaultApy.isLoading,
            basis:
              vaultApy.data?.estimated === false
                ? "Yearn's net APY over the past week"
                : "Yearn's estimate, as yearn.fi shows it: its APR oracle's net APR, compounded weekly",
          },
        }]
      : []),
    { id: "wallet", title: "Claim to wallet", detail: `${reward.symbol} sent to your wallet` },
  ];

  const submit = async () => {
    // a first claim through the helper: the escrow's authorization and the claim, as two
    // steps with their progress, in the app-wide modal
    if (choice !== "wallet" && helper.data?.allowed === false) {
      startClaimFlow({
        id: `${escrow}-${Date.now()}`,
        market,
        escrow,
        destination: choice,
        reward: { token: reward.token, symbol: reward.symbol, decimals: reward.decimals, raw: reward.raw },
        stake,
        vault,
      });
      return;
    }
    if (choice === "stake" && stake) {
      const hash = await run(`Claim & stake ${reward.symbol}`, () => txClaimAndStake(market, escrow, stake));
      if (!hash || !account) return;
      // what the stake minted, exactly: the claim has grown a little since the card's read
      const staked = await fetchClaimedAmount(hash, stake.staker, account).catch(() => reward.raw);
      offerMonolithStake({
        id: hash,
        token: reward.token,
        symbol: reward.symbol,
        decimals: reward.decimals,
        image: reward.image,
        price: reward.price,
        amount: staked > 0n ? staked : reward.raw,
        staked: true,
      });
    } else if (choice === "vault" && vault) {
      await run(`Claim & deposit ${reward.symbol} in Yearn`, () => txClaimAndCompound(market, escrow, vault));
    } else {
      claimToWallet();
    }
  };

  return (
    <div className="space-y-3">
      <div role="radiogroup" aria-label={`What to do with your ${reward.symbol}`} className="space-y-2">
        {choices.map((c) => {
          const selected = choice === c.id;
          return (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => setChoice(c.id)}
              className={cn(
                "flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                selected ? "border-primary bg-primary/10" : "border-border hover:border-primary/40",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 size-3.5 shrink-0 rounded-full border",
                  selected ? "border-[4px] border-primary" : "border-muted-foreground/50",
                )}
              />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{c.title}</span>
                <span className="block text-xs text-muted-foreground">{c.detail}</span>
              </span>
              {c.rate && <RateBadge rate={c.rate} />}
            </button>
          );
        })}
      </div>
      <Button className="w-full" disabled={isPending} onClick={submit}>
        {isPending
          ? "Claiming…"
          : choice === "stake"
            ? `Claim & stake ${amount} ${reward.symbol}`
            : choice === "vault"
              ? `Claim & deposit ${amount} ${reward.symbol}`
              : "Claim rewards"}
      </Button>
      {choice !== "wallet" && helper.data?.allowed === false && (
        <p className="text-xs text-muted-foreground">
          The first time, your escrow authorizes FiRM&apos;s claim helper to claim its rewards for you first
          {canBatch === false ? ": two transactions" : ", in the same transaction"}.
        </p>
      )}
    </div>
  );
}
