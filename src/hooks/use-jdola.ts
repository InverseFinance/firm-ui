"use client";

// jrDOLA (Junior Tranche) data: staking stats from /api/junior/jdola-staking,
// the connected user's jrDOLA position, and their escrow withdrawal state.
import { useQuery } from "@tanstack/react-query";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { apiGet } from "@/lib/api";
import { ADDRESSES } from "@/config/addresses";
import { JDOLA_ABI, ESCROW_ABI } from "@/lib/firm-jrdola";

const JDOLA = ADDRESSES.jdola as Address;
const ESCROW = ADDRESSES.juniorEscrow as Address;

type JdolaStakingResponse = {
  totalApy: number; // jrDOLA APY + sDOLA APY (percent)
  totalProjectedApy: number;
  apy: number; // jrDOLA-only (DBR auction) APY
  sDolaApy: number;
  tvlUsd: number;
  jrDolaExRate: number; // jrDOLA → sDOLA
  sDolaExRate: number; // sDOLA → DOLA
  jrDolaSupply: number;
  jrDolaTotalAssets: number; // in sDOLA
  exitWindow: number; // seconds
  withdrawFeePerc: number; // percent
  yearlyRewardBudget: number; // DBR/year allocated to the tranche
  weeklyRevenueInDola: number; // current epoch, so far
  pastWeekRevenueInDola: number; // the epoch the realized APY is derived from
};

/** Staking stats for the jrDOLA card + modal. */
export function useJdolaStaking() {
  const query = useQuery({
    queryKey: ["firm", "jdola-staking"],
    queryFn: () => apiGet<JdolaStakingResponse>("/junior/jdola-staking?"),
    staleTime: 15_000,
    refetchInterval: 30_000,
  });
  const d = query.data;
  return {
    totalApy: d?.totalApy ?? 0,
    totalProjectedApy: d?.totalProjectedApy ?? 0,
    apy: d?.apy ?? 0,
    sDolaApy: d?.sDolaApy ?? 0,
    tvlUsd: d?.tvlUsd ?? 0,
    jrDolaExRate: d?.jrDolaExRate ?? 0,
    sDolaExRate: d?.sDolaExRate ?? 0,
    jrDolaSupply: d?.jrDolaSupply ?? 0,
    jrDolaTotalAssets: d?.jrDolaTotalAssets ?? 0,
    exitWindow: d?.exitWindow ?? 0,
    withdrawFeePerc: d?.withdrawFeePerc ?? 0,
    yearlyRewardBudget: d?.yearlyRewardBudget ?? 0,
    weeklyRevenueInDola: d?.weeklyRevenueInDola ?? 0,
    pastWeekRevenueInDola: d?.pastWeekRevenueInDola ?? 0,
    isLoading: query.isLoading,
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
  exitWindowStart: number; // ms
  exitWindowEnd: number; // ms
  hasComingExit: boolean; // a withdrawal exists and the exit window hasn't ended
  isWithinExitWindow: boolean; // ready to complete now
  hasExpiredWithdrawal: boolean; // exit window ended without completing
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
    ],
  });

  const win = data?.[0]?.result as { start: bigint; end: bigint } | undefined;
  const pendingRaw = (data?.[1]?.result as bigint | undefined) ?? 0n;
  const exitWindowStart = win ? Number(win.start) * 1000 : 0;
  const exitWindowEnd = win ? Number(win.end) * 1000 : 0;
  const now = Date.now();

  return {
    pendingRaw,
    pending: Number(formatUnits(pendingRaw, 18)),
    exitWindowStart,
    exitWindowEnd,
    hasComingExit: exitWindowEnd ? now < exitWindowEnd : false,
    isWithinExitWindow: exitWindowStart ? now >= exitWindowStart && now <= exitWindowEnd : false,
    hasExpiredWithdrawal: exitWindowEnd ? now > exitWindowEnd : false,
    canCancel: exitWindowStart ? now >= exitWindowStart : false,
    refetch,
  };
}
