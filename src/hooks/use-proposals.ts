"use client";

import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

export type Proposal = {
  id: number;
  proposalNum: number;
  era: string;
  proposer: string;
  title: string;
  status: string;
  startTimestamp: number;
  endTimestamp: number;
  forVotes: number;
  againstVotes: number;
};

/** Last `limit` governance proposals from the Inverse API (full payload is heavy). */
export function useProposals(limit = 20): { proposals: Proposal[]; isLoading: boolean; isError: boolean } {
  const query = useQuery({
    queryKey: ["proposals"],
    queryFn: () => apiGet<{ proposals: Proposal[] }>("/proposals"),
    staleTime: 5 * 60_000,
    retry: 1,
  });

  const proposals = (query.data?.proposals ?? [])
    .slice()
    .sort((a, b) => b.proposalNum - a.proposalNum)
    .slice(0, limit);

  return { proposals, isLoading: query.isLoading, isError: query.isError };
}
