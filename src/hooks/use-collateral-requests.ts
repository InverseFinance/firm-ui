"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiGet } from "@/lib/api";

/** A single collateral request (legacy /f2/request-collateral shape). */
export type CollateralRequest = {
  key: string;
  timestamp: number;
  account: string;
  /** collateral token address (may be empty if only a symbol was given) */
  value?: string;
  symbol: string;
  description?: string;
  wouldUse?: boolean;
  decimals?: number;
};

export type RequestComment = {
  account: string;
  description: string;
  timestamp: number;
};

/** Requests for one collateral, grouped by symbol — forum-style. */
export type CollateralRequestGroup = {
  symbol: string;
  /** collateral token address, if any request provided one */
  address?: string;
  /** total number of requests in this group */
  count: number;
  /** most recent request timestamp */
  latestTimestamp: number;
  /** every request carrying a description, newest first */
  comments: RequestComment[];
  /** lowercased accounts that have requested this collateral */
  accounts: string[];
};

function groupBySymbol(requests: CollateralRequest[]): CollateralRequestGroup[] {
  const map = new Map<string, CollateralRequest[]>();
  for (const r of requests) {
    const key = (r.symbol || "").trim().toLowerCase();
    if (!key) continue;
    const arr = map.get(key);
    if (arr) arr.push(r);
    else map.set(key, [r]);
  }

  const groups: CollateralRequestGroup[] = [];
  for (const arr of map.values()) {
    const symbol = arr.find((r) => r.symbol)?.symbol.trim() || "—";
    const address = arr.find((r) => !!r.value)?.value;
    const comments = arr
      .filter((r) => !!r.description?.trim())
      .map((r) => ({ account: r.account, description: r.description!.trim(), timestamp: r.timestamp }))
      .sort((a, b) => b.timestamp - a.timestamp);
    const accounts = [...new Set(arr.map((r) => r.account?.toLowerCase()).filter(Boolean) as string[])];
    groups.push({
      symbol,
      address,
      count: arr.length,
      latestTimestamp: Math.max(...arr.map((r) => r.timestamp || 0)),
      comments,
      accounts,
    });
  }

  // most-requested first, then most recent
  return groups.sort((a, b) => b.count - a.count || b.latestTimestamp - a.latestTimestamp);
}

/** Collateral requests grouped by symbol, from the Inverse API. */
export function useCollateralRequests(): {
  groups: CollateralRequestGroup[];
  totalRequests: number;
  isLoading: boolean;
  isError: boolean;
} {
  const query = useQuery({
    queryKey: ["firm", "collateral-requests"],
    queryFn: () => apiGet<{ requests: CollateralRequest[] }>("/f2/request-collateral"),
    staleTime: 60_000,
    retry: 1,
  });

  const requests = query.data?.requests ?? [];
  const groups = useMemo(() => groupBySymbol(requests), [requests]);

  return {
    groups,
    totalRequests: requests.length,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
