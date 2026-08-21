"use client";

import { useQuery } from "@tanstack/react-query";
import type { Address } from "viem";
import { apiGet } from "@/lib/api";

export type Delegate = {
  address: Address;
  votingPower: number;
  /** How many accounts delegate to them — a rough proxy for how established they are. */
  delegators: number;
};

/** How many delegates the suggestion list offers. */
export const TOP_DELEGATES = 100;

type DelegatesResponse = {
  blockNumber: number;
  timestamp: number;
  delegates: Record<
    string,
    { address: string; votingPower?: number; delegators?: string[]; votes?: unknown[] }
  >;
};

/**
 * The top INV delegates by voting power, for the delegate-address autocomplete.
 *
 * The endpoint returns every delegate along with their full vote and delegator
 * history — around 370KB for ~700 entries, of which only ~200 hold any voting
 * power at all. Everything the suggestion list doesn't render is dropped here so
 * the query cache holds a small array rather than the whole payload.
 *
 * Pass `enabled` to defer the fetch until the list is actually opened.
 */
export function useTopDelegates(enabled = true) {
  const query = useQuery({
    queryKey: ["inverse", "delegates", "top", TOP_DELEGATES],
    enabled,
    staleTime: 10 * 60_000,
    queryFn: async (): Promise<Delegate[]> => {
      const data = await apiGet<DelegatesResponse>("/delegates");
      return Object.values(data.delegates ?? {})
        .map((d) => ({
          address: d.address as Address,
          votingPower: d.votingPower ?? 0,
          delegators: d.delegators?.length ?? 0,
        }))
        .sort((a, b) => b.votingPower - a.votingPower)
        .slice(0, TOP_DELEGATES);
    },
  });

  return {
    delegates: query.data ?? [],
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
