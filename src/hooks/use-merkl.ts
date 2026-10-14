"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import {
  fetchMerklCampaigns,
  fetchMerklRewards,
  isMerklRewardForMarket,
  merklFallbackIcon,
  merklRewardTokensOf,
  type MerklReward,
  type MerklRewardTokenDisplay,
} from "@/lib/merkl";
import type { FirmMarket } from "@/types/firm";

export const MERKL_REWARDS_KEY = ["firm", "merkl", "rewards"] as const;

/**
 * Reward-token metadata for live campaigns, keyed by lowercased market address.
 *
 * Decoration only: the APR and end date come from the market itself, so this
 * exists to put a token logo on the pill. `enabled` keeps it off the wire
 * entirely when nothing is incentivised — callers pass the market's own flag,
 * and React Query collapses every row's copy into one request.
 */
export function useMerklCampaigns(enabled: boolean) {
  const query = useQuery({
    queryKey: ["firm", "merkl", "campaigns"],
    enabled,
    queryFn: fetchMerklCampaigns,
    staleTime: 10 * 60_000,
    refetchInterval: 15 * 60_000,
    // a third-party outage shouldn't retry hard for a logo
    retry: 1,
  });
  return query.data ?? {};
}

/**
 * The token(s) a market's Merkl campaign pays, for the logo beside the rate.
 *
 * The markets API is preferred, and Merkl is only asked when the API doesn't
 * carry them — so the request stops firing by itself once `merklRewardTokens` is
 * populated, with no code change needed. Either way this is decoration: the rate
 * and end date always come from the market.
 */
export function useMerklRewardTokens(
  market: FirmMarket | undefined,
): MerklRewardTokenDisplay[] {
  const fromApi = merklRewardTokensOf(market);
  const needsFallback = !!market?.hasMerklRewards && fromApi.length === 0;
  const campaigns = useMerklCampaigns(needsFallback);

  if (!market?.hasMerklRewards) return [];
  if (fromApi.length > 0) return fromApi;
  const campaign = campaigns[market.address?.toLowerCase()];
  if (!campaign?.rewardSymbol && !campaign?.rewardIcon) return [];
  return [
    {
      symbol: campaign.rewardSymbol,
      icon: campaign.rewardIcon || merklFallbackIcon(campaign.rewardSymbol),
    },
  ];
}

export type MerklRewardsResult = {
  rewards: MerklReward[];
  /** claimable right now, in USD */
  totalUsd: number;
  /** accrued but awaiting Merkl's next root, in USD */
  pendingUsd: number;
  isLoading: boolean;
  refetch: () => void;
};

/**
 * The connected account's claimable FiRM rewards on Merkl.
 *
 * Account-wide rather than per-escrow: Merkl attributes a FIRM_DEBT campaign to
 * the borrower's own address, because that is what FiRM keys debt by. Callers
 * narrow to a single market with `filterMerklRewardsByMarket`.
 */
export function useMerklRewards(enabled = true): MerklRewardsResult {
  const { address } = useAccount();
  const query = useQuery({
    queryKey: [...MERKL_REWARDS_KEY, address],
    enabled: enabled && !!address,
    queryFn: () => fetchMerklRewards(address!),
    staleTime: 60_000,
    refetchInterval: 120_000,
    retry: 1,
  });

  const rewards = query.data ?? [];
  return {
    rewards,
    totalUsd: rewards.reduce((s, r) => s + r.claimableUsd, 0),
    pendingUsd: rewards.reduce((s, r) => s + r.pendingUsd, 0),
    isLoading: query.isLoading,
    refetch: () => void query.refetch(),
  };
}

/**
 * Narrow account-wide rewards to one market.
 *
 * A reward token can be paid by campaigns on several markets at once, and Merkl
 * reports one cumulative entitlement per token with a single proof covering all
 * of them. Splitting the amount per market would be a guess, so a reward that
 * touches this market is shown whole and the caller says so.
 *
 */
export function filterMerklRewardsByMarket(
  rewards: MerklReward[],
  market: FirmMarket | undefined,
): { rewards: MerklReward[]; sharedWithOtherMarkets: boolean } {
  if (!market?.address) return { rewards: [], sharedWithOtherMarkets: false };

  // by the market address in Merkl's reason, or the opportunity id in `merklUrl`
  const matching = rewards.filter((r) => isMerklRewardForMarket(r, market));
  // Merkl's `reason` format isn't contractual, so a reward that names no market,
  // on a market without a `merklUrl` to match it by, would otherwise make this
  // card claim the account has nothing — a worse error than showing a figure
  // that's slightly too broad. Fall back to the account's whole FiRM balance,
  // labelled as shared.
  const unattributable = matching.length === 0 && rewards.length > 0;
  const shown = unattributable ? rewards : matching;

  return {
    rewards: shown,
    // several sources behind one token means the figure isn't this market's alone
    sharedWithOtherMarkets:
      unattributable || shown.some((r) => r.markets.length > 1 || r.opportunityIds.length > 1),
  };
}

/** Markets with a live Merkl borrow incentive, for the explorer's filter chip. */
export function useHasMerklMarkets(markets: FirmMarket[]): boolean {
  return useMemo(() => markets.some((m) => m.hasMerklRewards), [markets]);
}
