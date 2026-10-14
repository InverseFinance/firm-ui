"use client";

import { useQuery } from "@tanstack/react-query";
import { ENS_TTL_MS, cachedEnsName, lookupEnsName } from "@/lib/ens";

/**
 * The address's primary ENS name, null when it has none (or until it's known).
 * Lookups are batched and kept for a day, see lib/ens.
 */
export function useEnsName(address: string | undefined, enabled = true): string | null {
  const key = address?.toLowerCase();
  const query = useQuery({
    queryKey: ["ens-name", key],
    enabled: enabled && !!key,
    queryFn: () => lookupEnsName(key!),
    // an answer on record shows straight away, and its age decides when it's stale
    initialData: () => (key ? cachedEnsName(key)?.name : undefined),
    initialDataUpdatedAt: () => (key ? cachedEnsName(key)?.at : undefined),
    staleTime: ENS_TTL_MS,
    gcTime: ENS_TTL_MS,
    retry: 1,
  });
  return query.data ?? null;
}
