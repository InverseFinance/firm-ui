"use client";

// The connected wallet's holdings in the yield vaults beside FiRM (sDOLA, jrDOLA
// and sINV), valued in USD with what each earns per month at its current APY.
// Balances and exchange rates come straight from the chain in one multicall;
// only the APYs and prices come from the API.
import { useMemo } from "react";
import { useAccount, useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { ADDRESSES } from "@/config/addresses";
import { SVAULT_ABI } from "@/config/abis";
import { JDOLA_ABI, ESCROW_ABI } from "@/lib/firm-jrdola";
import { SINV, SINV_ABI } from "@/lib/firm-sinv";
import { useDolaStaking } from "@/hooks/use-dola-staking";
import { useJdolaStaking } from "@/hooks/use-jdola";
import { useInvStaking } from "@/hooks/use-inv-staking";
import { usePricesQuery } from "@/hooks/use-rewards";

const SDOLA = ADDRESSES.sDola as Address;
const JDOLA = ADDRESSES.jdola as Address;
const ESCROW = ADDRESSES.juniorEscrow as Address;
const ONE = 10n ** 18n;

export type StakingKey = "sdola" | "jrdola" | "sinv";

export type StakingPosition = {
  key: StakingKey;
  valueUsd: number;
  /** sDOLA and jrDOLA: the DOLA the holding is worth, `valueUsd` being that at DOLA's market price */
  dola?: number;
  /** jrDOLA only: the part of `valueUsd` queued for withdrawal in the junior escrow */
  queuedUsd: number;
  /** percent */
  apy: number;
  monthlyYieldUsd: number;
};

const toNum = (v: unknown) => (typeof v === "bigint" ? Number(formatUnits(v, 18)) : 0);

// the realized APY is the headline everywhere else (nav, token cards), the
// projection only stands in while there's no realized figure yet
const headlineApy = (realized: number, projected: number) => (realized > 0 ? realized : projected);

export function useStakingPositions() {
  const { address } = useAccount();
  const reads = useReadContracts({
    query: { enabled: !!address, refetchInterval: 30_000 },
    contracts: [
      { address: SDOLA, abi: SVAULT_ABI, functionName: "balanceOf", args: [address as Address] },
      { address: SDOLA, abi: SVAULT_ABI, functionName: "convertToAssets", args: [ONE] },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "balanceOf", args: [address as Address] },
      // a queued withdrawal moves the shares into the escrow, they're still the user's
      { address: ESCROW, abi: ESCROW_ABI, functionName: "withdrawAmounts", args: [address as Address] },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "totalAssets" },
      { address: JDOLA, abi: JDOLA_ABI, functionName: "totalSupply" },
      { address: SINV, abi: SINV_ABI, functionName: "balanceOf", args: [address as Address] },
      { address: SINV, abi: SINV_ABI, functionName: "convertToAssets", args: [ONE] },
    ],
  });
  const sDola = useDolaStaking();
  const jrDola = useJdolaStaking();
  const sInv = useInvStaking();
  const prices = usePricesQuery();

  const sDolaApy = headlineApy(sDola.apy, sDola.projectedApy);
  const jrDolaApy = headlineApy(jrDola.totalApy, jrDola.totalProjectedApy);
  const sInvApy = headlineApy(sInv.apy, sInv.projectedApy);
  const dolaPrice = sDola.dolaPriceUsd;
  const invPrice = prices.data?.["inverse-finance"] ?? 0;

  const positions = useMemo<StakingPosition[]>(() => {
    const r = reads.data;
    // exchange rates: DOLA per sDOLA, sDOLA per jrDOLA, INV per sINV
    const sDolaRate = toNum(r?.[1]?.result);
    const jrSupply = toNum(r?.[5]?.result);
    const jrDolaRate = jrSupply > 0 ? toNum(r?.[4]?.result) / jrSupply : 0;
    const sInvRate = toNum(r?.[7]?.result);

    // DOLA the holdings are worth: sDOLA → DOLA, jrDOLA → sDOLA → DOLA
    const sDolaDola = toNum(r?.[0]?.result) * sDolaRate;
    const jrDolaToDola = (shares: number) => shares * jrDolaRate * sDolaRate;
    const queuedDola = jrDolaToDola(toNum(r?.[3]?.result));
    const jrDolaDola = jrDolaToDola(toNum(r?.[2]?.result)) + queuedDola;

    const position = (
      key: StakingKey,
      valueUsd: number,
      apy: number,
      dola?: number,
      queuedUsd = 0,
    ): StakingPosition => ({
      key,
      valueUsd,
      dola,
      queuedUsd,
      apy,
      monthlyYieldUsd: (valueUsd * apy) / 100 / 12,
    });

    return [
      position("sdola", sDolaDola * dolaPrice, sDolaApy, sDolaDola),
      position("jrdola", jrDolaDola * dolaPrice, jrDolaApy, jrDolaDola, queuedDola * dolaPrice),
      position("sinv", toNum(r?.[6]?.result) * sInvRate * invPrice, sInvApy),
      // hide dust, same $1 floor as the FiRM positions on /markets
    ].filter((p) => p.valueUsd >= 1);
  }, [reads.data, dolaPrice, invPrice, sDolaApy, jrDolaApy, sInvApy]);

  return {
    positions,
    totalUsd: positions.reduce((s, p) => s + p.valueUsd, 0),
    /** `totalUsd` with DOLA at $1 rather than its market price */
    totalUsdDolaAtPeg: positions.reduce((s, p) => s + (p.dola ?? p.valueUsd), 0),
    totalMonthlyYieldUsd: positions.reduce((s, p) => s + p.monthlyYieldUsd, 0),
    // values need the chain reads and the prices, monthly yields the APYs
    isLoading:
      reads.isLoading || prices.isLoading || sDola.isLoading || jrDola.isLoading || sInv.isLoading,
  };
}
