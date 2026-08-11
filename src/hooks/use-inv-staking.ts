"use client";

// sINV (staked INV) stats from the Inverse API (/api/inv-staking). APYs come
// back already as percents, same as the sibling dola-staking endpoint.
import { useQuery } from "@tanstack/react-query";
import { useAccount, useReadContract } from "wagmi";
import { formatUnits, type Address } from "viem";
import { apiGet } from "@/lib/api";
import { SINV, SINV_ABI } from "@/lib/firm-sinv";

type InvStakingResponse = {
  apy: number; // realized
  projectedApy: number;
  invMarketPrice: number;
  sInvTotalAssets: number; // in INV
};

export function useInvStaking() {
  const query = useQuery({
    queryKey: ["firm", "inv-staking"],
    queryFn: () => apiGet<InvStakingResponse>("/inv-staking"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });
  const d = query.data;
  return {
    apy: d?.apy ?? 0,
    projectedApy: d?.projectedApy ?? 0,
    tvlUsd: (d?.sInvTotalAssets ?? 0) * (d?.invMarketPrice ?? 0),
    isLoading: query.isLoading,
  };
}

/** The connected wallet's sINV shares and what they're worth in INV. */
export function useSInvPosition(enabled = true) {
  const { address } = useAccount();

  // INV per 1 sINV — public vault state, so it's read with or without a wallet
  // (the disconnected stake estimate needs it).
  const rate = useReadContract({
    address: SINV,
    abi: SINV_ABI,
    functionName: "convertToAssets",
    args: [10n ** 18n],
    query: { enabled, refetchInterval: 60_000 },
  });

  const bal = useReadContract({
    address: SINV,
    abi: SINV_ABI,
    functionName: "balanceOf",
    args: [address as Address],
    query: { enabled: enabled && !!address, refetchInterval: 30_000 },
  });

  const sharesRaw = (bal.data as bigint | undefined) ?? 0n;
  const exRate = Number(formatUnits((rate.data as bigint | undefined) ?? 0n, 18));
  const shares = Number(formatUnits(sharesRaw, 18));
  return {
    sharesRaw,
    shares,
    exRate,
    invValue: shares * exRate,
    refetch: () => {
      bal.refetch();
      rate.refetch();
    },
  };
}
