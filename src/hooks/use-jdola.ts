"use client";

// jrDOLA (Junior Tranche) data: staking stats from /api/junior/jdola-staking,
// the connected user's jrDOLA position, and their escrow withdrawal state.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { apiGet } from "@/lib/api";
import { ADDRESSES } from "@/config/addresses";
import { JDOLA_ABI, ESCROW_ABI } from "@/lib/firm-jrdola";
import { useDolaStaking } from "@/hooks/use-dola-staking";
import { useDbrPrice } from "@/hooks/use-markets";
import { calcVaultRates } from "@/lib/staking-apy";

const JDOLA = ADDRESSES.jdola as Address;
const ESCROW = ADDRESSES.juniorEscrow as Address;

type JdolaStakingResponse = {
  totalApy: number; // jrDOLA APY + sDOLA APY (percent)
  totalProjectedApy: number;
  apy: number; // jrDOLA-only (DBR auction) APY
  projectedApy: number; // jrDOLA-only
  sDolaApy: number;
  tvlUsd: number;
  jrDolaExRate: number; // jrDOLA → sDOLA
  sDolaExRate: number; // sDOLA → DOLA
  jrDolaSupply: number;
  jrDolaTotalAssets: number; // in sDOLA
  exitWindow: number; // seconds
  withdrawFeePerc: number; // percent
  yearlyRewardBudget: number; // DBR/year allocated to the tranche
  weeklyRevenue: number; // current epoch, so far, in sDOLA
  pastWeekRevenue: number; // the epoch the realized APY is derived from, in sDOLA
  weeklyRevenueInDola: number;
  pastWeekRevenueInDola: number;
  dolaPriceUsd: number;
};

const toNum = (v: unknown) => (typeof v === "bigint" ? Number(formatUnits(v, 18)) : 0);

/**
 * Staking stats for the jrDOLA card + modal.
 *
 * With `{ live: true }` the vault's totalAssets/totalSupply come from the chain
 * and the APYs + TVL are recomputed from them (jrDOLA's DBR rate is a function
 * of total assets, so it moves with every deposit). The sDOLA leg is recomputed
 * the same way — the headline APY is jrDOLA's own yield plus the underlying
 * sDOLA yield. The API snapshot is the fallback for everything.
 */
export function useJdolaStaking({ live = false }: { live?: boolean } = {}) {
  const query = useQuery({
    queryKey: ["firm", "jdola-staking"],
    queryFn: () => apiGet<JdolaStakingResponse>("/junior/jdola-staking?"),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const d = query.data;

  const onchain = useReadContracts({
    query: { enabled: live, refetchInterval: 30_000 },
    contracts: [
      { address: JDOLA, abi: JDOLA_ABI, functionName: "totalAssets" },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "totalSupply" },
    ],
  });
  const dbrPriceUsd = useDbrPrice(live)?.priceUsd ?? 0;
  // the senior pool, whose yield jrDOLA sits on top of
  const sDola = useDolaStaking({ live });

  const liveTotalAssets = toNum(onchain.data?.[0]?.result);
  const liveSupply = toNum(onchain.data?.[1]?.result);

  // jrDOLA's DBR budget is spread over its assets, so the rate is live too
  const rates =
    liveTotalAssets > 0 && d
      ? calcVaultRates({
          totalAssets: liveTotalAssets,
          weeklyRevenue: d.weeklyRevenue,
          pastWeekRevenue: d.pastWeekRevenue,
          dbrRatePerDola: d.yearlyRewardBudget / liveTotalAssets,
          dbrPriceUsd,
        })
      : null;

  const apy = rates?.apy ?? d?.apy ?? 0;
  const projectedApy =
    (dbrPriceUsd > 0 ? rates?.projectedApy : undefined) ?? d?.projectedApy ?? 0;

  const jrDolaTotalAssets = liveTotalAssets || d?.jrDolaTotalAssets || 0;
  const jrDolaSupply = liveSupply || d?.jrDolaSupply || 0;
  // assets are held in sDOLA, so the TVL is a two-hop conversion: sDOLA → DOLA → USD
  const sDolaExRate = sDola.sDolaExRate || d?.sDolaExRate || 0;
  const dolaPriceUsd = d?.dolaPriceUsd ?? sDola.dolaPriceUsd;

  // the sDOLA leg comes from its own endpoint — until it lands, the jrDOLA API's
  // precomputed totals beat summing a half-loaded pair
  const hasSDola = sDola.apy > 0 || sDola.projectedApy > 0;

  return {
    totalApy: hasSDola ? apy + sDola.apy : (d?.totalApy ?? 0),
    totalProjectedApy: hasSDola
      ? projectedApy + sDola.projectedApy
      : (d?.totalProjectedApy ?? 0),
    apy,
    projectedApy,
    sDolaApy: hasSDola ? sDola.apy : (d?.sDolaApy ?? 0),
    tvlUsd:
      liveTotalAssets > 0 && sDolaExRate > 0
        ? liveTotalAssets * sDolaExRate * dolaPriceUsd
        : (d?.tvlUsd ?? 0),
    jrDolaExRate:
      jrDolaTotalAssets > 0 && jrDolaSupply > 0
        ? jrDolaTotalAssets / jrDolaSupply
        : (d?.jrDolaExRate ?? 0),
    sDolaExRate,
    jrDolaSupply,
    jrDolaTotalAssets,
    exitWindow: d?.exitWindow ?? 0,
    withdrawFeePerc: d?.withdrawFeePerc ?? 0,
    yearlyRewardBudget: d?.yearlyRewardBudget ?? 0,
    weeklyRevenueInDola: d?.weeklyRevenueInDola ?? 0,
    pastWeekRevenueInDola: d?.pastWeekRevenueInDola ?? 0,
    isLoading: query.isLoading,
    refetch: () => {
      query.refetch();
      onchain.refetch();
      sDola.refetch();
    },
  };
}

/** Connected user's jrDOLA balance and the vault's total supply. */
export function useJrDolaPosition(enabled = true) {
  const { address } = useAccount();
  const { data, refetch } = useReadContracts({
    query: { enabled: enabled && !!address, refetchInterval: 30_000 },
    contracts: [
      { address: JDOLA, abi: JDOLA_ABI, functionName: "balanceOf", args: [address as Address] },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "totalSupply" },
    ],
  });
  const balanceRaw = (data?.[0]?.result as bigint | undefined) ?? 0n;
  const supplyRaw = (data?.[1]?.result as bigint | undefined) ?? 0n;
  return {
    balanceRaw,
    balance: Number(formatUnits(balanceRaw, 18)),
    supplyRaw,
    supply: Number(formatUnits(supplyRaw, 18)),
    refetch,
  };
}

export type JuniorWithdrawState = {
  pendingRaw: bigint;
  pending: number; // jrDOLA shares queued
  /**
   * Every jrDOLA share sitting in the escrow, across all accounts — the escrow's
   * balance is exactly the sum of everyone's queued amounts, this account's
   * included. The withdraw-delay model prices the queue as a whole, so this is
   * what it needs, not one account's slice of it.
   */
  escrowSharesRaw: bigint;
  hasPending: boolean; // shares are sitting in the escrow, whatever the window says
  exitWindowStart: number; // ms
  exitWindowEnd: number; // ms
  hasComingExit: boolean; // a withdrawal exists and the exit window hasn't ended
  isWithinExitWindow: boolean; // ready to complete now
  hasExpiredWithdrawal: boolean; // exit window ended without completing — needs renewing
  canCancel: boolean; // exit window has started
  refetch: () => void;
};

/** The connected user's queued-withdrawal state in the junior escrow. */
export function useJuniorWithdrawState(enabled = true): JuniorWithdrawState {
  const { address } = useAccount();
  const { data, refetch } = useReadContracts({
    query: { enabled: enabled && !!address, refetchInterval: 15_000 },
    contracts: [
      { address: ESCROW, abi: ESCROW_ABI, functionName: "exitWindows", args: [address as Address] },
      { address: ESCROW, abi: ESCROW_ABI, functionName: "withdrawAmounts", args: [address as Address] },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "balanceOf", args: [ESCROW] },
    ],
  });

  const win = data?.[0]?.result as { start: bigint; end: bigint } | undefined;
  const pendingRaw = (data?.[1]?.result as bigint | undefined) ?? 0n;
  const escrowSharesRaw = (data?.[2]?.result as bigint | undefined) ?? 0n;
  const exitWindowStart = win ? Number(win.start) * 1000 : 0;
  const exitWindowEnd = win ? Number(win.end) * 1000 : 0;
  const now = Date.now();

  // The escrow keeps the last window around after a withdrawal is completed or
  // cancelled, so every flag below is gated on shares actually being queued —
  // otherwise a finished withdrawal reads as a permanently expired one.
  const hasPending = pendingRaw > 0n;

  return {
    pendingRaw,
    pending: Number(formatUnits(pendingRaw, 18)),
    escrowSharesRaw,
    hasPending,
    exitWindowStart,
    exitWindowEnd,
    hasComingExit: hasPending && !!exitWindowEnd && now < exitWindowEnd,
    isWithinExitWindow:
      hasPending && !!exitWindowStart && now >= exitWindowStart && now <= exitWindowEnd,
    hasExpiredWithdrawal: hasPending && !!exitWindowEnd && now > exitWindowEnd,
    canCancel: hasPending && !!exitWindowStart && now >= exitWindowStart,
    refetch,
  };
}

export type JrDolaWithdrawStatus = "none" | "queued" | "active" | "expired";

export type JrDolaStakerPosition = {
  account: string;
  balance: number; // jrDOLA shares held
  balanceInDola: number;
  withdrawAmount: number; // jrDOLA shares queued in the escrow
  withdrawAmountDola: number;
  withdrawStatus: JrDolaWithdrawStatus;
  startMs: number; // exit window opens — 0 unless queued/active
  endMs: number; // exit window closes — 0 unless queued/active
  isBefore: boolean;
  isWithin: boolean;
  isExpired: boolean;
};

type JStakersResponse = {
  errorOrNotSupported: boolean;
  timestamp: number;
  positions: JrDolaStakerPosition[];
};

/** Every jrDOLA holder plus anyone with a withdrawal in the escrow. */
export function useJrDolaStakers() {
  const query = useQuery({
    queryKey: ["firm", "jdola-stakers"],
    queryFn: () => apiGet<JStakersResponse>("/junior/j-stakers?"),
    staleTime: 60_000,
    refetchInterval: 120_000,
  });

  // the endpoint unions current holders (lowercased) with past withdrawers (checksummed),
  // so an account in both lists comes back twice — keep the first of each
  const positions = useMemo(() => {
    const seen = new Set<string>();
    return (query.data?.positions ?? []).filter((p) => {
      const key = p.account.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [query.data]);

  return {
    positions,
    timestamp: query.data?.timestamp ?? 0,
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
