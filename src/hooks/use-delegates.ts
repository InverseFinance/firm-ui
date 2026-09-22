"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { apiGet } from "@/lib/api";

export type Delegate = {
  address: Address;
  votingPower: number;
  /** How many accounts delegate to them — a rough proxy for how established they are. */
  delegators: number;
  /** Share of the recent proposals they voted on, 0..1 — see `recentProposals`. */
  participation: number;
};

/** How many delegates the suggestion list offers. */
export const TOP_DELEGATES = 100;

/** How far back participation looks, in proposals. */
export const RECENT_PROPOSALS = 50;

type DelegatesResponse = {
  blockNumber: number;
  timestamp: number;
  delegates: Record<
    string,
    {
      address: string;
      votingPower?: number;
      delegators?: string[];
      votes?: { proposalId: number }[];
    }
  >;
};

/**
 * The top INV delegates by voting power, for the delegate-address autocomplete.
 *
 * The endpoint returns every delegate along with their full vote and delegator
 * history — around 370KB for ~700 entries, of which only ~200 hold any voting
 * power at all. Participation is worked out from those vote records here, then
 * everything the suggestion list doesn't render is dropped, so the query cache
 * holds a small array rather than the whole payload.
 *
 * Participation needs no second request: the governor numbers its proposals
 * contiguously, so "the last N" is simply the N highest proposal ids seen. Vote
 * records carry the governor's own id — not the site-wide `proposalNum`, which
 * is offset by the earlier Alpha governor's proposals — so the two can't be mixed.
 *
 * Pass `enabled` to defer the fetch until the list is actually opened.
 */
export function useTopDelegates(enabled = true) {
  const query = useQuery({
    queryKey: ["inverse", "delegates", "top", TOP_DELEGATES, RECENT_PROPOSALS],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<{ delegates: Delegate[]; recentProposals: number }> => {
      const data = await apiGet<DelegatesResponse>("/delegates");
      const all = Object.values(data.delegates ?? {});

      // the latest proposal anyone has voted on anchors the window
      let latestId = 0;
      for (const d of all) for (const v of d.votes ?? []) if (v.proposalId > latestId) latestId = v.proposalId;
      const recentProposals = Math.min(RECENT_PROPOSALS, latestId);
      const oldestId = latestId - recentProposals + 1;

      const delegates = all
        .map((d) => {
          // distinct ids: a delegate can't vote twice, but don't trust the feed on it
          const voted = new Set(
            (d.votes ?? []).map((v) => v.proposalId).filter((id) => id >= oldestId && id <= latestId),
          );
          return {
            address: d.address as Address,
            votingPower: d.votingPower ?? 0,
            delegators: d.delegators?.length ?? 0,
            participation: recentProposals > 0 ? voted.size / recentProposals : 0,
          };
        })
        .sort((a, b) => b.votingPower - a.votingPower)
        .slice(0, TOP_DELEGATES);

      return { delegates, recentProposals };
    },
  });

  return {
    delegates: query.data?.delegates ?? [],
    /** the window participation was measured over — RECENT_PROPOSALS unless fewer exist */
    recentProposals: query.data?.recentProposals ?? RECENT_PROPOSALS,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
