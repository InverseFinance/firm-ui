"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Address } from "viem";
import { useAccount } from "wagmi";
import { AlertTriangle, CheckCircle2, Gift } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useMarketRewards, type PricedReward } from "@/hooks/use-rewards";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { usePoaGate } from "@/lib/poa";
import { useCanBatch } from "@/hooks/use-multisig";
import { fetchClaimedAmount, txClaimRewards } from "@/lib/rewards";
import { fetchMonolithStakingStats, getMonolithStaking, offerMonolithStake } from "@/lib/monolith";
import {
  claimHelperOptions,
  fetchClaimHelperState,
  fetchVaultApy,
  claimRecipientRefusal,
  startClaimFlow,
  txClaimAndCompound,
  txClaimAndStake,
  type ClaimRecipient,
} from "@/lib/claim-helper";
import { Input } from "@/components/ui/input";
import { RecipientProblem, useIsBareContract, useRecipient, type Recipient } from "@/components/markets/deposit-on-behalf";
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
  const queryClient = useQueryClient();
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
    // a merkle claim pays all that's left of the token, what the other markets' StakeDAO
    // vaults earned too (ex: swanUSD-DOLA's and sinvUSD-DOLA's DOLA): their rewards, read
    // again, no longer list it, rather than offer a claim that would revert
    if (hash && merkleClaims.length) {
      void queryClient.invalidateQueries({ queryKey: ["firm", "rewards"], refetchType: "all" });
    }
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

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * An advanced option, off by default: the staked tokens or vault shares to another
 * address than the borrower's (the helper's claimAndStakeTo / claimAndCompoundTo).
 */
function ClaimRecipientField({
  enabled,
  onToggle,
  input,
  onInput,
  recipient,
  refusal,
  token,
  transferable,
}: {
  enabled: boolean;
  onToggle: (v: boolean) => void;
  input: string;
  onInput: (v: string) => void;
  recipient: Recipient;
  /** an address the claim can't go to: the helper's own, or the staker's or vault's */
  refusal: "helper" | "target" | null;
  token: string;
  /** vault shares move like any token; a stake (sSWAN) never leaves the address it's minted to */
  transferable: boolean;
}) {
  const ok = recipient.status === "ok" ? recipient : null;
  const isBareContract = useIsBareContract(ok && !ok.isSelf && !refusal ? ok.address : undefined);
  return (
    <div className="rounded-lg border border-border/70 px-3 py-2">
      <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-muted-foreground">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="size-3.5 accent-[var(--color-primary)]"
        />
        Advanced: send the {token} to another address
      </label>
      {enabled && (
        <div className="mt-2 space-y-1.5">
          <Input
            placeholder="Recipient address (0x…) or ENS name"
            value={input}
            onChange={(e) => onInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="h-8 font-mono text-xs"
          />
          {refusal ? (
            <p className="text-xs text-destructive">
              {refusal === "helper" ? "That's FiRM's claim helper" : `That's the ${token} contract itself`}: it can&apos;t be
              the recipient.
            </p>
          ) : ok ? (
            <p className={cn("flex items-start gap-1.5 text-xs", ok.isSelf ? "text-muted-foreground" : "text-success")}>
              {!ok.isSelf && <CheckCircle2 className="mt-px size-3.5 shrink-0" />}
              <span>
                {ok.isSelf ? (
                  "That's your own address: the same as leaving this off."
                ) : (
                  <>
                    The {token} goes to <span className="font-semibold">{ok.name ?? short(ok.address)}</span>
                    {ok.name && <span className="font-mono"> ({short(ok.address)})</span>}
                  </>
                )}
              </span>
            </p>
          ) : (
            <RecipientProblem recipient={recipient} input={input} />
          )}
          {isBareContract && (
            <p className="flex items-start gap-1.5 text-xs text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" />
              <span>
                This address is a smart contract. Unless it can {transferable ? "move or redeem" : "unstake"} the {token}{" "}
                itself, {transferable ? "the shares" : "the stake"} would be stuck there.
              </span>
            </p>
          )}
          {!transferable && (
            <p className="text-xs text-muted-foreground">
              {token} can&apos;t be transferred: only the recipient can claim its revenue, delegate its votes or unstake it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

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
  run: ReturnType<typeof useFirmAction>["run"];
  isPending: boolean;
  claimToWallet: () => void;
}) {
  const { address: account } = useAccount();
  // staking or depositing the reward enters a position: the wallet's proof of agreement first, as for
  // a stake (lib/poa); sent to the wallet, it's a claim like any other
  const ensurePoa = usePoaGate();
  const canBatch = useCanBatch();
  const { stake, vault } = options;
  const [choice, setChoice] = useState<Destination>(stake ? "stake" : vault ? "vault" : "wallet");
  // advanced, off by default: the staked tokens or vault shares to another address
  const [toOther, setToOther] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const recipient = useRecipient(toOther ? recipientInput : "", account);
  const recipientOk = recipient.status === "ok" ? recipient : null;
  const viaHelper = choice !== "wallet";
  const refusal = recipientOk
    ? claimRecipientRefusal(recipientOk.address, choice === "stake" ? stake?.staker : choice === "vault" ? vault?.vault : undefined)
    : null;
  // whom the claim credits, when not the borrower (their own address counts as no recipient)
  const sendTo: ClaimRecipient | undefined =
    viaHelper && toOther && recipientOk && !recipientOk.isSelf && !refusal
      ? { address: recipientOk.address, name: recipientOk.name }
      : undefined;
  // a recipient asked for that isn't an address it can use yet: nothing goes out meanwhile
  const recipientPending = viaHelper && toOther && (!recipientOk || !!refusal);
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
      if (!(await ensurePoa())) return;
      startClaimFlow({
        id: `${escrow}-${Date.now()}`,
        market,
        escrow,
        destination: choice,
        reward: { token: reward.token, symbol: reward.symbol, decimals: reward.decimals, raw: reward.raw },
        stake,
        vault,
        recipient: sendTo,
      });
      return;
    }
    if (choice === "stake" && stake) {
      const hash = await run(`Claim & stake ${reward.symbol}`, () => txClaimAndStake(market, escrow, stake, sendTo), {
        needPoaFirst: true,
      });
      if (!hash || !account) return;
      // what the stake minted, exactly: the claim has grown a little since the card's read
      const staked = await fetchClaimedAmount(hash, stake.staker, sendTo?.address ?? account).catch(() => reward.raw);
      offerMonolithStake({
        id: hash,
        token: reward.token,
        symbol: reward.symbol,
        decimals: reward.decimals,
        image: reward.image,
        price: reward.price,
        amount: staked > 0n ? staked : reward.raw,
        staked: true,
        recipient: sendTo,
      });
    } else if (choice === "vault" && vault) {
      await run(`Claim & deposit ${reward.symbol} in Yearn`, () => txClaimAndCompound(market, escrow, vault, sendTo), {
        needPoaFirst: true,
      });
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
      {viaHelper && (
        <ClaimRecipientField
          enabled={toOther}
          onToggle={setToOther}
          input={recipientInput}
          onInput={setRecipientInput}
          recipient={recipient}
          refusal={refusal}
          token={choice === "stake" ? (stake?.stakedSymbol ?? reward.symbol) : (vault?.symbol ?? reward.symbol)}
          transferable={choice === "vault"}
        />
      )}
      <Button className="w-full" disabled={isPending || recipientPending} onClick={submit}>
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
