"use client";

import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { useAccount, useReadContract } from "wagmi";
import { formatUnits, type Address } from "viem";
import { ERC20_ABI, F2_HELPER_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { apiGet } from "@/lib/api";
import {
  canDepositUnderlying,
  fetchAleData,
  fetchUnderlyingExRate,
  getCollateralToCoverDebt,
  getLeverageUpImpact,
  getLeverageDownImpact,
  type AleData,
  type CoverDebtSale,
  type LeverageImpact,
} from "@/lib/firm-ale";
import {
  checkedSafePlan,
  planSafeLeverageDown,
  planSafeLeverageUp,
  safeBatchUnsupported,
  supportsSwapRounds,
  type SafeLeverageDownParams,
  type SafeLeveragePlan,
  type SafeLeverageUpParams,
} from "@/lib/firm-safe-leverage";
import { useCanBatch } from "@/hooks/use-multisig";
import type { FirmMarket } from "@/types/firm";

/** A Safe borrows the cap but only spends the DOLA required for its exact DBR output. */
export function useSafeDbrCost(minDbr?: bigint) {
  const { data: pool } = useReadContract({
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "curvePool",
    query: { enabled: !!minDbr, refetchInterval: 30_000 },
  });
  const aero = !!minDbr && !!pool && pool.toLowerCase() !== ADDRESSES.dbrDolaCurvePool.toLowerCase();
  const { data } = useQuery({
    queryKey: ["firm", "safe-dbr-cost", pool, minDbr?.toString()],
    enabled: aero,
    queryFn: () => apiGet<{ amount: string }>(`/dbr/quote?side=exactOut&amount=${minDbr}`, { cache: "no-store" }),
    refetchInterval: 30_000,
  });
  return { aero, spend: aero && data?.amount ? Number(formatUnits(BigInt(data.amount), 18)) : undefined };
}

type SafePlanState = { plan: SafeLeveragePlan | undefined; error: string | undefined; isLoading: boolean };

// a plan with swaps asks the aggregators a few times per round: sized again less often
const planRefetchInterval = (params: { market: FirmMarket; aleData: AleData } | null) =>
  params && supportsSwapRounds(params.market, params.aleData) ? 60_000 : 30_000;

// a sizing that can't be done says why; anything else (the RPC...) is a retry away
const safePlanError = (error: unknown) =>
  !error
    ? undefined
    : error instanceof Error && error.name === "SafeLeverageError"
      ? error.message
      : `Couldn't size the Safe's rounds: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`;

/**
 * A Safe's leverage rounds for the form's inputs, sized on the chain and
 * simulated (see lib/firm-safe-leverage): what the form shows, and whether it can
 * be sent. The transaction sizes them again as it's sent.
 */
/**
 * What a plan's query tells the form. A Safe whose connection can't batch couldn't
 * send its rounds (see safeBatchUnsupported): it's told so, without sizing them.
 */
function planState(
  query: { data?: SafeLeveragePlan; error: unknown; isFetching: boolean; isPlaceholderData: boolean },
  asked: boolean,
  canBatch: boolean | undefined,
  connector: { id: string; name: string } | undefined,
): SafePlanState {
  if (asked && canBatch === false) return { plan: undefined, error: safeBatchUnsupported(connector), isLoading: false };
  return {
    plan: query.data,
    error: safePlanError(query.error),
    isLoading:
      (asked && canBatch === undefined) || (query.isFetching && !query.data && !query.error) || query.isPlaceholderData,
  };
}

export function useSafeLeverageUpPlan(params: SafeLeverageUpParams | null): SafePlanState {
  const { address, connector } = useAccount();
  const canBatch = useCanBatch();
  const query = useQuery({
    queryKey: [
      "firm",
      "safe-leverage-up",
      address,
      params?.market.address,
      params?.initialDeposit.toString(),
      params?.depositIsDola,
      params?.depositIsUnderlying,
      params?.borrow.toString(),
      params?.dbrDays,
      params?.slippagePerc,
    ],
    enabled: !!params && !!address && canBatch === true,
    queryFn: async () => checkedSafePlan(await planSafeLeverageUp(params!, address!), address!),
    staleTime: 20_000,
    refetchInterval: planRefetchInterval(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
  return planState(query, !!params && !!address, canBatch, connector);
}

export function useSafeLeverageDownPlan(params: SafeLeverageDownParams | null): SafePlanState {
  const { address, connector } = useAccount();
  const canBatch = useCanBatch();
  const query = useQuery({
    queryKey: [
      "firm",
      "safe-leverage-down",
      address,
      params?.market.address,
      params?.sell.toString(),
      params?.extraDola.toString(),
      params?.repayAll,
      params?.slippagePerc,
    ],
    enabled: !!params && !!address && canBatch === true,
    queryFn: async () => checkedSafePlan(await planSafeLeverageDown(params!, address!), address!),
    staleTime: 20_000,
    refetchInterval: planRefetchInterval(params),
    retry: false,
    placeholderData: keepPreviousData,
  });
  return planState(query, !!params && !!address, canBatch, connector);
}

/** On-chain ALE routing config for a market (also tells if leverage is available). */
export function useAleData(market: FirmMarket | undefined): { aleData: AleData | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: ["firm", "ale-data", market?.address],
    enabled: !!market,
    queryFn: () => fetchAleData(market!),
    staleTime: 5 * 60_000,
  });
  return { aleData: query.data, isLoading: query.isLoading };
}

export type AleUnderlying = {
  token: Address;
  symbol: string;
  image?: string;
  /** undefined until read */
  decimals: number | undefined;
  /** wallet balance, 0 until the decimals are known */
  balance: number;
  balanceRaw: bigint;
  /** underlying per unit of collateral (the vault's share price), undefined until read */
  exRate: number | undefined;
  refetchBalance: () => void;
};

/**
 * The collateral's underlying when it can be a leverage deposit (`canDepositUnderlying`,
 * ex: SwanUSD on sSwanUSD), with the wallet balance and the vault's rate. Null otherwise.
 */
export function useAleUnderlying(market: FirmMarket, aleData: AleData | undefined): AleUnderlying | null {
  const { address: account } = useAccount();
  const enabled = canDepositUnderlying(market, aleData);
  const token = enabled ? aleData!.buySellToken : undefined;
  const { data: decimals } = useReadContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "decimals",
    query: { enabled, staleTime: Infinity },
  });
  const { data: balanceRaw = 0n, refetch: refetchBalance } = useReadContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: account ? [account] : undefined,
    query: { enabled: enabled && !!account, refetchInterval: 30_000 },
  });
  const { data: exRate } = useQuery({
    queryKey: ["firm", "underlying-ex-rate", market.address],
    enabled,
    queryFn: () => fetchUnderlyingExRate(market),
    staleTime: 60_000,
  });
  if (!enabled) return null;
  return {
    token: token!,
    symbol: market.underlyingSymbol!,
    image: market.underlyingImage,
    decimals: decimals === undefined ? undefined : Number(decimals),
    balance: decimals === undefined ? 0 : Number(formatUnits(balanceRaw, Number(decimals))),
    balanceRaw,
    exRate,
    refetchBalance: () => void refetchBalance(),
  };
}

export function useLeverageUpImpact(
  market: FirmMarket | undefined,
  aleData: AleData | undefined,
  leverageLevel: number,
  deposits: number,
  // collateral units — or DOLA when initialDepositIsDola
  initialDeposit: number,
  slippagePerc: string,
  dolaPrice: number,
  enabled: boolean,
  initialDepositIsDola = false,
  /** hand-typed borrow amount; quoted as-is instead of derived from the level */
  exactDolaAmount = 0,
  /** round a level-derived amount before pricing the collateral for it */
  roundDirection: "up" | "down" | null = null,
): { impact: LeverageImpact | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: [
      "firm",
      "leverage-up",
      market?.address,
      leverageLevel.toFixed(2),
      deposits.toFixed(6),
      initialDeposit.toFixed(6),
      slippagePerc,
      initialDepositIsDola,
      exactDolaAmount.toFixed(6),
      roundDirection,
    ],
    enabled: enabled && !!market && !!aleData && leverageLevel > 1 && deposits + initialDeposit > 0,
    queryFn: () =>
      getLeverageUpImpact(
        market!,
        aleData!,
        leverageLevel,
        deposits,
        initialDeposit,
        slippagePerc,
        dolaPrice,
        initialDepositIsDola,
        exactDolaAmount,
        roundDirection,
      ),
    staleTime: 12_000,
    refetchInterval: 12_000,
    placeholderData: keepPreviousData,
  });
  // "loading" while first-fetching OR while showing stale data for changed inputs
  // (keepPreviousData) — but NOT during a same-key background refetch (no flicker)
  return { impact: query.data, isLoading: (query.isFetching && !query.data) || query.isPlaceholderData };
}

export function useLeverageDownImpact(
  market: FirmMarket | undefined,
  aleData: AleData | undefined,
  collateralToWithdraw: number,
  slippagePerc: string,
  dolaPrice: number,
  enabled: boolean,
): { impact: LeverageImpact | undefined; isLoading: boolean } {
  const query = useQuery({
    queryKey: ["firm", "leverage-down", market?.address, collateralToWithdraw.toFixed(6), slippagePerc],
    enabled: enabled && !!market && !!aleData && collateralToWithdraw > 0,
    queryFn: () => getLeverageDownImpact(market!, aleData!, collateralToWithdraw, slippagePerc, dolaPrice),
    staleTime: 20_000,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
  // "loading" while first-fetching OR while showing stale data for changed inputs
  // (keepPreviousData) — but NOT during a same-key background refetch (no flicker)
  return { impact: query.data, isLoading: (query.isFetching && !query.data) || query.isPlaceholderData };
}

/**
 * The sale that repays a position's whole debt (see `getCollateralToCoverDebt`),
 * re-sized on the same cadence as the deleverage quote so the amount keeps
 * covering while it's on screen.
 */
export function useCoverDebtSale(
  market: FirmMarket | undefined,
  aleData: AleData | undefined,
  debt: number,
  depositsRaw: bigint,
  slippagePerc: string,
  dolaPrice: number,
  enabled: boolean,
): { sale: CoverDebtSale | undefined; isLoading: boolean } {
  const query = useQuery({
    // bigint doesn't survive the key hash, hence the string
    queryKey: ["firm", "cover-debt", market?.address, debt.toFixed(6), depositsRaw.toString(), slippagePerc],
    enabled: enabled && !!market && !!aleData && debt > 0 && depositsRaw > 0n,
    queryFn: () =>
      getCollateralToCoverDebt(market!, aleData!, debt, depositsRaw, slippagePerc, dolaPrice),
    staleTime: 20_000,
    refetchInterval: 30_000,
    placeholderData: keepPreviousData,
  });
  return { sale: query.data, isLoading: (query.isFetching && !query.data) || query.isPlaceholderData };
}
