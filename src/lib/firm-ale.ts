// Accelerated Leverage Engine (ALE) — leverage / deleverage in one tx.
// Ported from util/firm-ale.ts:
//  - leverage up: borrow DOLA (flash-minted by the ALE), swap it for collateral
//    (1inch/Odos/Enso via the inverse.finance ale-proxy), deposit — authorized by
//    an EIP-712 BorrowOnBehalf permit signed for the ALE.
//  - leverage down: withdraw collateral (WithdrawOnBehalf permit), swap to DOLA,
//    repay debt.
//  - LP markets (isAleWithoutSwap): no aggregator swap — the ALE's market helper
//    converts DOLA <-> LP directly; the transformer data carries the min out.
import { getAccount, readContract } from "@wagmi/core";
import {
  encodeAbiParameters,
  formatUnits,
  parseAbi,
  parseUnits,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ERC20_ABI, F2_ALE_ABI, F2_MARKET_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { getFirmSignature } from "@/lib/firm-sign";
import { approxDbrAndDolaNeeded, DEFAULT_DBR_BUY_SLIPPAGE } from "@/lib/firm-tx";
import { approval, contractCall, deferred, sendTxCalls } from "@/lib/tx-send";
import { getQueryClient } from "@/lib/query-client";
import { API_BASE } from "@/lib/api";
import { calcNewHealth, swapReferencePrice, theoreticalMaxLeverage } from "@/lib/firm-math";
import { isStableCollateral } from "@/lib/markets";
import {
  getCollateralLpOutputFromDolaDeposit,
  getDolaOutputFromLpWithdraw,
  getSDolaExRate,
} from "@/lib/curve-lp";
import type { FirmMarket } from "@/types/firm";

const ALE = ADDRESSES.f2ale;
const DOLA = ADDRESSES.DOLA;
// matches the legacy sanity factor before sending a leverage tx
const ANOMALY_PERC_FACTOR = 0.95;

export type AleData = {
  buySellToken: Address;
  collateral: Address;
  helper: Address;
  useProxy: boolean;
  isTransformToDola: boolean;
  hasAleFeat: boolean;
};

export async function fetchAleData(market: FirmMarket): Promise<AleData> {
  const [buySellToken, collateral, helper, useProxy] = (await readContract(wagmiConfig, {
    address: ALE,
    abi: F2_ALE_ABI,
    functionName: "markets",
    args: [market.address as Address],
  })) as readonly [Address, Address, Address, boolean];
  return {
    buySellToken,
    collateral,
    helper,
    useProxy,
    isTransformToDola: buySellToken.toLowerCase() === DOLA.toLowerCase(),
    hasAleFeat: buySellToken !== zeroAddress,
  };
}

// ---------------------------------------------------------------------------
// Quotes via the inverse.finance ale-proxy (KyberSwap / Enso routing)
// ---------------------------------------------------------------------------

export type AleQuote = {
  data: Hex;
  allowanceTarget: Address;
  exchangeProxy: Address;
  value: string;
  buyAmount?: string;
  extraHelperData?: Hex;
  bestProxyName?: string;
  msg?: string;
  validationErrors?: { field: string; reason: string }[];
  /** swap data: the output it was built on, from which the minimum it enforces derives */
  swapAmountOut?: string;
  /** swap data: who it pays (the ALE unless swapping for an account itself) */
  recipient?: string;
  /** the route it goes through, when the aggregator describes it */
  route?: AleRouteHop[];
};

/** One step of a swap's route, in the aggregator's own names (the ale-proxy's RouteHop). */
export type AleRouteHop = {
  /** KyberSwap's source id (e.g. "uniswap-v3"), Enso's standard or the aggregator it goes through; "enso" for its own steps */
  protocol: string;
  /** KyberSwap's hops are all "swap"; Enso's: "swap", "deposit", "redeem"... */
  action: string;
  /** the pools it trades in, lowercase, when the aggregator says */
  pools: string[];
  tokenIn: string[];
  tokenOut: string[];
  /** KyberSwap: what goes into the hop, and the split path it's on */
  amountIn?: string;
  amountOut?: string;
  path?: number;
};

/**
 * A swap an account makes itself rather than through the ALE (a Safe's leverage
 * rounds): it sends the tokens and gets the output.
 */
export type AleSwapFor = {
  recipient: Address;
  /** unix seconds after which the swap data reverts, where the aggregator takes one */
  deadline?: number;
  /** the one aggregator to quote, e.g. the same for every swap of a batch */
  aggregator?: string;
  /** routed around these, in the aggregator's names from a route it gave: pools (KyberSwap only) and protocols */
  excludedPools?: string[];
  excludedProtocols?: string[];
};

export async function getAleSellQuote(
  buyToken: string,
  sellToken: string,
  sellAmount: string,
  slippagePercentage: string | number,
  priceOnly = false,
  swapFor?: AleSwapFor,
): Promise<AleQuote> {
  const method = priceOnly ? "quote" : "swap";
  const forAccount = swapFor
    ? `&recipient=${swapFor.recipient}${swapFor.deadline ? `&deadline=${swapFor.deadline}` : ""}${swapFor.aggregator ? `&aggregator=${swapFor.aggregator}` : ""}` +
      (swapFor.excludedPools?.length ? `&excludedPools=${swapFor.excludedPools.join(",")}` : "") +
      (swapFor.excludedProtocols?.length ? `&excludedProtocols=${swapFor.excludedProtocols.map(encodeURIComponent).join(",")}` : "")
    : "";
  const url = `${API_BASE}/f2/ale-proxy?method=${method}&buyToken=${buyToken.toLowerCase()}&sellToken=${sellToken.toLowerCase()}&sellAmount=${sellAmount}&slippagePercentage=${slippagePercentage}${forAccount}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000);
  try {
    // an account's swap data is asked for once per round, so is never reused: a
    // retry doesn't get the failure the browser kept a moment, either
    const res = await fetch(url, { signal: controller.signal, ...(swapFor ? { cache: "no-store" as const } : {}) });
    return (await res.json()) as AleQuote;
  } finally {
    clearTimeout(timeout);
  }
}

export function defaultAleSlippage(market: FirmMarket): string {
  return market.underlying?.isStable ? "0.05" : "0.1";
}

/**
 * Reachable leverage levels for a position, stepping by 0.01.
 * Ported from FirmBoostInfos' `getSteps` (inverse-web): every step is health-simulated
 * against the CURRENT deposits AND the CURRENT debt, so an already-indebted position
 * gets a lower max than a fresh one — 1/(1-CF) only holds when there is no debt yet.
 * `deposits` must include the initial deposit made in the same tx, if any.
 */
export function leverageSteps(
  market: FirmMarket,
  deposits: number,
  debt: number,
  isLeverageUp = true,
  dolaPrice = 1,
  aleSlippage = 0,
): number[] {
  const theoreticalMaxLevel = theoreticalMaxLeverage(market.collateralFactor);
  // health floor the legacy app keeps the position above
  const safeMinHealth = (market.collateralFactor >= 0.9 || market.underlying.isStable) ? 0.15 : 1.5;
  const baseWorth = market.price ? deposits * market.price : 0;
  // The boost borrows what the collateral it buys costs: a PT costs more than its
  // oracle's price (see swapReferencePrice), so pricing the borrow at the oracle's
  // would offer levels whose debt is past the borrowing limit (up to 11.5x where
  // 7.8x is reachable on a PT a year from maturity). Never above the oracle's max.
  const refPrice = isLeverageUp && market.isPendle && market.price ? swapReferencePrice(market) : undefined;
  const borrowPriceRatio = refPrice ? Math.max(1, refPrice / market.price) : 1;
  const steps: number[] = [];

  let level = 1;
  let previousPerc: number | undefined;
  // deleveraging: allow one last step past full repayment, the extra DOLA goes to the wallet
  let doLastOne = false;

  while (true) {
    level += 0.01;
    const effective = isLeverageUp ? level : 1 / level;
    const desiredWorth = baseWorth * effective;
    const deltaBorrow = (desiredWorth - baseWorth) * borrowPriceRatio * (1 / (dolaPrice || 1));
    const targetCollateral = market.price ? desiredWorth / market.price : 0;

    const { newPerc, newDebtSigned } = calcNewHealth(
      market,
      deposits,
      debt,
      targetCollateral - deposits,
      deltaBorrow,
    );

    // the step before this one already crossed the floor → drop it too
    if (previousPerc !== undefined && previousPerc >= safeMinHealth && newPerc < safeMinHealth) {
      // temp reUSD case
      return steps.slice(0, market.name.includes('reUSD') ? -10 : -1);
    }
    if (newPerc <= safeMinHealth || (level+0.1) >= theoreticalMaxLevel || doLastOne) {
      return steps;
    }

    steps.push(level);
    doLastOne = newDebtSigned <= 0 && Math.abs(newDebtSigned) >= debt * (aleSlippage / 100);
    previousPerc = newPerc;
  }
}

/**
 * Highest leverage the position can reach while staying above the safe health floor.
 * Returns 1 when there is nothing left to leverage (e.g. already borrowed to the limit).
 */
export function maxLeverage(
  market: FirmMarket,
  deposits = 0,
  debt = 0,
  isLeverageUp = true,
  dolaPrice = 1,
  aleSlippage = 0,
): number {
  const theoreticalMaxLevel = theoreticalMaxLeverage(market.collateralFactor);
  const steps = leverageSteps(market, deposits, debt, isLeverageUp, dolaPrice, aleSlippage);
  const last = steps[steps.length - 1];
  if (!last) return 1;
  // deleverage rounds up so the max sits slightly above what repays all the debt
  const rounded = isLeverageUp ? Math.floor(last * 100) / 100 : Math.ceil(last * 100) / 100;
  return Math.min(rounded, (theoreticalMaxLevel-0.1));
}

/** The token the ALE swaps DOLA against for this market (PT markets swap the PT itself). */
function swapTokenFor(market: FirmMarket, aleData: AleData): Address {
  if (market.isPendle) return market.collateral as Address;
  return aleData.buySellToken !== zeroAddress ? aleData.buySellToken : (market.collateral as Address);
}

/**
 * Whether the ALE swaps the collateral's underlying, its helper converting to and
 * from the vault (ex: sSwanUSD swaps SwanUSD, st-yCRV yCRV): swap amounts are then in
 * underlying units, not collateral ones. The legacy rule (FirmBoostInfos), whether or
 * not the helper takes transformer data: st-yCRV's takes none, and its vault's share
 * is worth ~2.66 yCRV.
 */
export function swapsUnderlying(market: FirmMarket, aleData: AleData): boolean {
  return (
    aleData.useProxy &&
    !market.isPendle &&
    aleData.buySellToken !== zeroAddress &&
    aleData.buySellToken.toLowerCase() !== market.collateral.toLowerCase()
  );
}

/** What a leverage-up's initial deposit is paid in. */
export type LeverageDepositAsset = "collateral" | "dola" | "underlying";

/**
 * Whether a leverage-up can take the collateral's underlying as its initial deposit,
 * like the legacy app (ex: SwanUSD into sSwanUSD): the ALE's helper converts it along
 * with the swapped tokens. Tied to `swapsUnderlying`, the case whose sizing applies
 * the vault's rate.
 */
export function canDepositUnderlying(market: FirmMarket, aleData: AleData | undefined): boolean {
  return !!aleData && !!market.underlyingSymbol && swapsUnderlying(market, aleData);
}

// ---------------------------------------------------------------------------
// Impact estimation (drives the UI before sending)
// ---------------------------------------------------------------------------

export type LeverageImpact = {
  dolaAmount: number; // DOLA borrowed (up) or DOLA received from swap (down)
  collateralAmount: number; // collateral acquired (up) or withdrawn (down)
  errorMsg?: string;
  bestProxyName?: string;
  /** priced at the oracle because the pool couldn't be read: no real rate, so no price impact */
  oracleEstimate?: boolean;
};

/** A swap's price impact. */
export type PriceImpact = {
  /** value received over value given, less one, in percent: negative is a loss */
  perc: number;
  /** the same difference in USD */
  usd: number;
};

/** Loss, in percent of the value swapped, from which a price impact is flagged... */
export const PRICE_IMPACT_WARN_PERC = 1;
/** ...and from which it's flagged as high. */
export const PRICE_IMPACT_HIGH_PERC = 3;

export type PriceImpactLevel = "low" | "medium" | "high";

export function priceImpactLevel(perc: number): PriceImpactLevel {
  return -perc >= PRICE_IMPACT_HIGH_PERC ? "high" : -perc >= PRICE_IMPACT_WARN_PERC ? "medium" : "low";
}

/** How much worse than Pendle's price a PT leverage quote may be, slippage included. */
export const PT_QUOTE_TOLERANCE_PERC = 2;

/**
 * Why a leverage quote for a Pendle PT is refused, if it is. Neither of the usual
 * bounds catches a bad fill: the PT's oracle values it below what Pendle sells it at,
 * so checking against the oracle refuses fair quotes, and Pendle never prices a PT
 * above the $1 it redeems for, so a cap at $1 lets through anything Pendle quotes (up
 * to ~10% overpaid a year from maturity). The quote is checked against Pendle's own
 * price instead (`swapReferencePrice`), DOLA at its market price: refused when the
 * least it can buy, after slippage, is more than PT_QUOTE_TOLERANCE_PERC under what
 * that DOLA buys at Pendle's price, or when there's no Pendle price to check it against.
 */
export function ptLeverageQuoteError(
  market: FirmMarket,
  dolaIn: number,
  minCollateralOut: number,
  dolaPrice: number,
): string | undefined {
  const refPrice = swapReferencePrice(market);
  if (!refPrice) {
    return `Pendle's price for ${market.name} is unavailable right now, so a leverage quote can't be checked against it. Try again later.`;
  }
  const fairOut = (dolaIn * dolaPrice) / refPrice;
  // also refuses a missing min-out (NaN, 0) for a swap that buys something
  if (!(minCollateralOut >= fairOut * (1 - PT_QUOTE_TOLERANCE_PERC / 100))) {
    return `This quote, slippage included, is more than ${PT_QUOTE_TOLERANCE_PERC}% worse than Pendle's price for ${market.name}. Lower the slippage or the amount, or try again later.`;
  }
  return undefined;
}

/**
 * Price impact of the swap behind a leverage (DOLA → collateral) or a deleverage
 * (collateral → DOLA): what it returns against what it gives, the collateral at its
 * `swapReferencePrice` (the oracle's but for a PT) and DOLA at its market price.
 * Counting DOLA at $1 would read its distance from the peg as impact: below $1,
 * every leverage would show a loss and every deleverage a gain. Undefined unless both
 * sides have a value.
 */
export function swapPriceImpact(
  direction: "up" | "down",
  dolaAmount: number,
  collateralAmount: number,
  collateralPrice: number | undefined,
  dolaMarketPrice: number,
): PriceImpact | undefined {
  if (collateralPrice === undefined) return undefined;
  const dolaUsd = dolaAmount * dolaMarketPrice;
  const collateralUsd = collateralAmount * collateralPrice;
  if (!(dolaUsd > 0) || !(collateralUsd > 0)) return undefined;
  const [given, received] = direction === "up" ? [dolaUsd, collateralUsd] : [collateralUsd, dolaUsd];
  return { perc: (received / given - 1) * 100, usd: received - given };
}

/**
 * Leverage up: for a target leverage level, how much DOLA must be borrowed and
 * how much collateral that buys. Mirrors getLeverageImpact (FirmBoostInfos).
 */
/**
 * Borrow amounts are rounded to a tidy figure rather than a quote's raw output.
 * `canRoundUp` is false at the top of the leverage range, where rounding up
 * would push the position past the max level.
 */
export function roundDolaAmount(amount: number, canRoundUp = false): number {
  const precision = amount <= 50_000 ? 50 : amount <= 500_000 ? 100 : 1000;
  return Math[canRoundUp ? "round" : "floor"](amount / precision) * precision;
}

export async function getLeverageUpImpact(
  market: FirmMarket,
  aleData: AleData,
  leverageLevel: number,
  deposits: number,
  // collateral units — or DOLA when initialDepositIsDola (LP markets only)
  initialDeposit: number,
  slippagePerc: string,
  dolaPrice = 1,
  initialDepositIsDola = false,
  /**
   * When the user types the borrow amount by hand, quote that exact amount
   * instead of deriving one from the leverage level — otherwise the quote and
   * the position preview describe a different trade than the one that gets sent.
   */
  exactDolaAmount = 0,
  /**
   * Round a level-derived borrow amount to a tidy figure *before* pricing the
   * collateral, so the estimate and the min-out describe the amount that will
   * actually be borrowed. "down" at the top of the range, where rounding up
   * would overshoot the max level. A hand-typed amount is never rounded.
   */
  roundDirection: "up" | "down" | null = null,
): Promise<LeverageImpact> {
  const isManualAmount = exactDolaAmount > 0;
  const settle = (amount: number) =>
    !isManualAmount && roundDirection ? roundDolaAmount(amount, roundDirection === "up") : amount;
  if (market.isAleWithoutSwap) {
    // DOLA-LP markets: no aggregator — the ALE market-helper adds DOLA liquidity
    // to the Curve pool directly; everything is estimated via calc_token_amount
    // (mirrors useCollateralLpOutputFromDeposit + getLeverageImpact in the legacy app).
    try {
      const [sDolaExRate, underlyingExRate] = await Promise.all([
        market.nonProxySwapType?.includes("sDOLA") ? getSDolaExRate() : Promise.resolve(1),
        fetchUnderlyingExRate(market),
      ]);
      // a DOLA initial deposit is first converted to its LP equivalent via the
      // pool calc (NOT oracle price) — it determines the base the leverage applies to
      const initialDepositInCollateral = initialDepositIsDola
        ? initialDeposit > 0
          ? await getCollateralLpOutputFromDolaDeposit(market, aleData, initialDeposit, sDolaExRate, underlyingExRate)
          : 0
        : initialDeposit;
      const base = deposits > 0 ? deposits + initialDepositInCollateral : initialDepositInCollateral;
      const baseWorth = base * market.price;
      const dolaAmount = settle(isManualAmount ? exactDolaAmount : (baseWorth * leverageLevel - baseWorth) * dolaPrice);
      // the pool calc runs on the TOTAL DOLA converted: new debt + DOLA deposit
      const totalDolaConverted = dolaAmount + (initialDepositIsDola ? initialDeposit : 0);
      const collateralAmount = await getCollateralLpOutputFromDolaDeposit(
        market,
        aleData,
        totalDolaConverted,
        sDolaExRate,
        underlyingExRate,
      );
      return { dolaAmount, collateralAmount };
    } catch {
      // same fallback as the legacy app without a signer: oracle-price estimate
      const baseFallback =
        deposits + (initialDepositIsDola ? (initialDeposit * dolaPrice) / market.price : initialDeposit);
      const baseWorthFallback = baseFallback * market.price;
      const dolaAmount = settle(
        isManualAmount ? exactDolaAmount : (baseWorthFallback * leverageLevel - baseWorthFallback) * dolaPrice,
      );
      const totalDolaConverted = dolaAmount + (initialDepositIsDola ? initialDeposit : 0);
      return { dolaAmount, collateralAmount: (totalDolaConverted * dolaPrice) / market.price, oracleEstimate: true };
    }
  }

  const base = deposits > 0 ? deposits + initialDeposit : initialDeposit;

  const sellToken = swapTokenFor(market, aleData);
  // collateral → swap token units (1 unless the swap token is the vault's underlying)
  const exRate = swapsUnderlying(market, aleData) ? await fetchUnderlyingExRate(market) : 1;

  // 1) how much DOLA does selling the desired extra collateral yield → amount to
  //    borrow. Skipped when the user typed the amount: that IS the answer.
  let dolaAmount = exactDolaAmount;
  if (!isManualAmount) {
    const amountUp = base * leverageLevel - base;
    const q1 = await getAleSellQuote(
      DOLA,
      sellToken,
      parseUnits(String(amountUp * exRate), market.decimals).toString(),
      slippagePerc,
      true,
    );
    if (!q1?.buyAmount || q1.msg) return { dolaAmount: 0, collateralAmount: 0, errorMsg: q1?.msg || "Quote failed" };
    dolaAmount = settle(Number(formatUnits(BigInt(q1.buyAmount), 18)));
  }
  // rounding can zero out a very small boost — nothing to swap, so don't ask
  if (dolaAmount <= 0) return { dolaAmount: 0, collateralAmount: 0 };

  // 2) selling that DOLA buys how much collateral (the real expected out)
  const q2 = await getAleSellQuote(sellToken, DOLA, parseUnits(String(dolaAmount), 18).toString(), slippagePerc, true);
  if (!q2?.buyAmount || q2.msg) return { dolaAmount, collateralAmount: 0, errorMsg: q2?.msg || "Quote failed" };
  const collateralAmount = Number(formatUnits(BigInt(q2.buyAmount), market.decimals)) / exRate;

  return { dolaAmount, collateralAmount, bestProxyName: q2.bestProxyName };
}

/**
 * Leverage down: selling `collateralToWithdraw` repays how much DOLA.
 */
export async function getLeverageDownImpact(
  market: FirmMarket,
  aleData: AleData,
  collateralToWithdraw: number,
  slippagePerc: string,
  dolaPrice = 1,
): Promise<LeverageImpact> {
  if (market.isAleWithoutSwap) {
    // estimate DOLA out via calc_withdraw_one_coin on the Curve pool
    // (yearn shares → root LP via pricePerShare, sDOLA proceeds → DOLA)
    try {
      const [sDolaExRate, underlyingExRate] = await Promise.all([
        market.nonProxySwapType?.includes("sDOLA") ? getSDolaExRate() : Promise.resolve(1),
        fetchUnderlyingExRate(market),
      ]);
      const dolaAmount = await getDolaOutputFromLpWithdraw(
        market,
        aleData,
        collateralToWithdraw,
        sDolaExRate,
        underlyingExRate,
      );
      return { dolaAmount, collateralAmount: collateralToWithdraw };
    } catch {
      // legacy no-signer fallback: oracle-price estimate
      const dolaAmount = (collateralToWithdraw * market.price) / dolaPrice;
      return { dolaAmount, collateralAmount: collateralToWithdraw, oracleEstimate: true };
    }
  }
  const sellToken = swapTokenFor(market, aleData);
  // collateral → swap token units (1 unless the swap token is the vault's underlying)
  const exRate = swapsUnderlying(market, aleData) ? await fetchUnderlyingExRate(market) : 1;
  const q = await getAleSellQuote(
    DOLA,
    sellToken,
    parseUnits((collateralToWithdraw * exRate).toFixed(market.decimals), market.decimals).toString(),
    slippagePerc,
    true,
  );
  if (!q?.buyAmount || q.msg) return { dolaAmount: 0, collateralAmount: collateralToWithdraw, errorMsg: q?.msg || "Quote failed" };
  return { dolaAmount: Number(formatUnits(BigInt(q.buyAmount), 18)), collateralAmount: collateralToWithdraw };
}

/**
 * Headroom over the debt when sizing a sale to repay all of it: the form
 * re-quotes while the user reviews and the tx swaps on a fresh quote, so an
 * amount that only just covers could drift short and leave a sliver of debt.
 * Stable and LP collateral barely moves in that time, so it gets the thinner one.
 */
export function coverDebtMargin(market: FirmMarket): number {
  return isStableCollateral(market) ? 0.0007 : 0.001;
}

// a sale covering the debt by more than its margin and this is sized down again
const COVER_DEBT_OVERSHOOT = 0.005;

/** `coverDebtMargin` as a percent label, e.g. "0.07%". */
export const coverDebtMarginText = (market: FirmMarket) =>
  `${+(coverDebtMargin(market) * 100).toFixed(2)}%`;

export type CoverDebtSale = {
  /** collateral to sell, as the exact decimal string the deleverage tx takes */
  amount: string;
  collateral: number;
  /** DOLA the sale is quoted at (before slippage), from the quote that sized it */
  dolaOut: number;
  /** whether the sale's minimum out repays the whole debt — false only when even
   *  selling every last unit of collateral falls short */
  covers: boolean;
  /** `dolaOut` is an oracle-price estimate (see `LeverageImpact`) */
  oracleEstimate?: boolean;
  errorMsg?: string;
};

/**
 * How much collateral to sell for the sale's minimum DOLA out (quote less
 * slippage) to repay `debt` in full, with `coverDebtMargin` to spare.
 *
 * The oracle price gives a first guess, then real quotes calibrate it: bigger
 * trades price a little worse, so the first pass rescales on the rate that size
 * actually got, and the next ones on the rate the last bit added got, between
 * the last two quotes (in a thin pool it's well under the average rate, which
 * then keeps coming up short), each nudged up a hair, until a re-quote confirms
 * it covers. Capped at the deposits, which then go in as their exact balance.
 */
export async function getCollateralToCoverDebt(
  market: FirmMarket,
  aleData: AleData,
  debt: number,
  depositsRaw: bigint,
  slippagePerc: string,
  dolaPrice = 1,
): Promise<CoverDebtSale> {
  const decimals = market.decimals ?? 18;
  const deposits = Number(formatUnits(depositsRaw, decimals));
  const slipFactor = 1 - (parseFloat(slippagePerc) || 0) / 100;
  const target = debt * (1 + coverDebtMargin(market));
  // rounded up at 8 places at most; everything goes in as the exact balance so
  // rounding can't ask the escrow for more than it holds
  const sale = (collateral: number, impact: LeverageImpact, covers: boolean): CoverDebtSale => {
    const places = Math.min(decimals, 8);
    const rounded = (Math.ceil(collateral * 10 ** places) / 10 ** places).toFixed(places);
    const sellsAll = parseFloat(rounded) >= deposits;
    return {
      amount: sellsAll
        ? formatUnits(depositsRaw, decimals)
        : places > 0
          ? rounded.replace(/\.?0+$/, "")
          : rounded,
      collateral: sellsAll ? deposits : collateral,
      dolaOut: impact.dolaAmount,
      covers,
      oracleEstimate: impact.oracleEstimate,
    };
  };

  let collateral = Math.min(deposits, (target * dolaPrice) / ((market.price || 1) * slipFactor));
  let last: { collateral: number; minOut: number } | undefined;
  // the smallest sale a quote confirmed covers, should none come closer
  let covering: { collateral: number; impact: LeverageImpact } | undefined;
  for (let round = 0; round < 6; round++) {
    const impact = await getLeverageDownImpact(market, aleData, collateral, slippagePerc, dolaPrice);
    if (impact.errorMsg || !(impact.dolaAmount > 0)) {
      return { amount: "", collateral: 0, dolaOut: 0, covers: false, errorMsg: impact.errorMsg || "Quote failed" };
    }
    const minOut = impact.dolaAmount * slipFactor;
    if (minOut >= target && (!covering || collateral < covering.collateral)) covering = { collateral, impact };
    // the oracle guess is only a starting point, an amount counts once a quote
    // for exactly that size confirms it; one covering far more (a noisy quote
    // overshot) would sell collateral for nothing, and is sized down again
    if (round > 0 && minOut >= target && minOut <= target * (1 + COVER_DEBT_OVERSHOOT)) return sale(collateral, impact, true);
    if (collateral >= deposits) return sale(deposits, impact, minOut >= debt);
    // what the last bit added got, when the quotes are far enough apart to tell, and
    // it's not so far under the average that two quotes' noise would size a sale of
    // everything (half of it bounds the step to twice the average rate's)
    const sloped =
      last && Math.abs(collateral - last.collateral) > collateral * 1e-6
        ? (minOut - last.minOut) / (collateral - last.collateral)
        : 0;
    const marginalRate = sloped >= (minOut / collateral) * 0.5 ? sloped : 0;
    last = { collateral, minOut };
    // the nudge stays well under the margin, or it would be the real overshoot
    collateral = Math.min(
      deposits,
      marginalRate > 0
        ? collateral + (target * 1.0001 - minOut) / marginalRate
        : collateral * (target / minOut) * 1.0001,
    );
  }
  if (covering) return sale(covering.collateral, covering.impact, true);
  return { amount: "", collateral: 0, dolaOut: 0, covers: false, errorMsg: "Quotes kept moving, try again" };
}

const VAULT_RATE_ABI = parseAbi([
  "function pricePerShare() view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
]);

/** Underlying per whole vault share, in raw units, for yv-/ERC4626 collaterals (null if n/a). */
async function fetchUnderlyingExRateRaw(market: FirmMarket): Promise<bigint | null> {
  try {
    if (market.underlyingWithPricePerShare) {
      return (await readContract(wagmiConfig, {
        address: market.collateral as Address,
        abi: VAULT_RATE_ABI,
        functionName: "pricePerShare",
      })) as bigint;
    }
    if (market.isERC4626Collateral) {
      return (await readContract(wagmiConfig, {
        address: market.collateral as Address,
        abi: VAULT_RATE_ABI,
        functionName: "convertToAssets",
        args: [10n ** BigInt(market.decimals)],
      })) as bigint;
    }
  } catch {
    // unreadable: treated as 1:1
  }
  return null;
}

/** Vault share → underlying exchange rate for yv-/ERC4626 collaterals (1 if n/a). */
export async function fetchUnderlyingExRate(market: FirmMarket): Promise<number> {
  const rate = await fetchUnderlyingExRateRaw(market);
  return rate === null ? 1 : Number(formatUnits(rate, market.decimals));
}

// ---------------------------------------------------------------------------
// Transformer data encodings (per market.aleTransformerType)
// ---------------------------------------------------------------------------

export function encodeTransformer(market: FirmMarket, minAmount: bigint, pendleData?: Hex): Hex {
  switch (market.aleTransformerType) {
    case "marketAddress":
      return encodeAbiParameters([{ type: "address" }], [market.address as Address]);
    case "marketAddressAndAmount":
      return encodeAbiParameters(
        [{ type: "address" }, { type: "uint256" }],
        [market.address as Address, minAmount],
      );
    case "marketAddressAndAmountAndPendleData":
      return encodeAbiParameters(
        [{ type: "address" }, { type: "uint256" }, { type: "bytes" }],
        [market.address as Address, minAmount, pendleData || "0x"],
      );
    default:
      return "0x";
  }
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

export async function txLeverageUp(
  market: FirmMarket,
  aleData: AleData,
  dolaToBorrow: number, // DOLA borrowed to buy collateral
  initialDeposit: string, // optional extra deposit from wallet, in `depositAsset` units
  minCollateralOut: number, // estimated collateral out × (1 - slippage)
  slippagePerc: string,
  autoBuyDbr: boolean,
  durationDays: number,
  dolaPrice = 1,
  // Anything but the collateral goes in with depositCollateral=false, as the ALE's
  // buySellToken, converted along with the swap's output:
  //  - "dola", DOLA-LP markets (isTransformToDola): deposit + borrowed DOLA become LP
  //  - "underlying", vaults whose ALE swaps the underlying (canDepositUnderlying)
  depositAsset: LeverageDepositAsset = "collateral",
): Promise<Hash> {
  const depositIsDola = depositAsset === "dola";
  if (depositAsset === "underlying" && !canDepositUnderlying(market, aleData)) {
    throw new Error(`${market.name} leverage can't take ${market.underlyingSymbol ?? "its underlying"} as a deposit`);
  }
  const depositToken: Address =
    depositAsset === "collateral" ? (market.collateral as Address) : depositIsDola ? DOLA : aleData.buySellToken;
  const depositDecimals =
    depositAsset === "underlying"
      ? Number(await readContract(wagmiConfig, { address: depositToken, abi: ERC20_ABI, functionName: "decimals" }))
      : depositIsDola
        ? 18
        : market.decimals;
  const dolaToBorrowBn = parseUnits(dolaToBorrow.toFixed(18), 18);
  const initialDepositBn = parseUnits(initialDeposit || "0", depositDecimals);

  // helper transform min with anomaly guard (same as legacy), checked before anything is sent
  let minMint: bigint | undefined;
  if (aleData.buySellToken !== zeroAddress && market.aleTransformerType) {
    // when the initial deposit is DOLA it gets converted along with the borrowed DOLA,
    // so the min-out must cover the total converted amount
    const initialDepositNum = parseFloat(initialDeposit || "0");
    const dolaConverted = dolaToBorrow + (depositIsDola && aleData.isTransformToDola ? initialDepositNum : 0);
    if (market.isPendle) {
      // against Pendle's price for the PT, not its oracle's (ptLeverageQuoteError)
      const ptError = ptLeverageQuoteError(market, dolaConverted, minCollateralOut, dolaPrice);
      if (ptError) throw new Error(ptError);
    } else if (minCollateralOut < (dolaConverted / market.price) * ANOMALY_PERC_FACTOR) {
      throw new Error("Leverage sanity check failed — min collateral out is anomalously low");
    }
    // yearn-vault markets without proxy: the helper mints the underlying LP first,
    // so the min amount must be expressed in underlying LP units, not vault shares
    const underlyingExRate = aleData.useProxy ? 1 : await fetchUnderlyingExRate(market);
    console.log('minCollateralOut', minCollateralOut)
    console.log('underlyingExRate', underlyingExRate)
    console.log('minMint', minCollateralOut * underlyingExRate)
    minMint = parseUnits((minCollateralOut * underlyingExRate).toFixed(market.decimals), market.decimals);
  }

  return sendTxCalls([
    // the ALE pulls the initial deposit from the user's wallet: the collateral, DOLA or the underlying
    approval(depositToken, ALE, initialDepositBn),
    // signed and quoted once the approval is confirmed: the permit's deadline and
    // the quote run from then
    deferred(async () => {
      // optional DBR auto-buy rides along in the same tx
      let dbrData = { amountIn: 0n, minOut: 0n, dola: 0n };
      let totalDolaToBorrow = dolaToBorrowBn;
      if (autoBuyDbr && durationDays > 0) {
        const approx = await approxDbrAndDolaNeeded(dolaToBorrowBn, durationDays, DEFAULT_DBR_BUY_SLIPPAGE);
        dbrData = { amountIn: approx.dolaForDbrWithSlippage, minOut: approx.minDbr, dola: 0n };
        totalDolaToBorrow = approx.maxDola;
      }
      const sig = await getFirmSignature(market.address as Address, totalDolaToBorrow, "BorrowOnBehalf", ALE);
      const permit = { deadline: sig.deadline, v: sig.v, r: sig.r, s: sig.s };

      // swap quote (real tx data) — LP markets skip the aggregator entirely
      let quote: AleQuote;
      if (market.isAleWithoutSwap) {
        quote = { data: "0x", allowanceTarget: zeroAddress, exchangeProxy: zeroAddress, value: "0" };
      } else {
        const sellToken = swapTokenFor(market, aleData);
        quote = await getAleSellQuote(sellToken, DOLA, dolaToBorrowBn.toString(), slippagePerc, false);
        if (!quote?.data || quote.msg) {
          throw new Error(quote?.validationErrors?.length ? `Swap validation failed: ${quote.validationErrors[0].field} ${quote.validationErrors[0].reason}` : "Getting a swap quote failed");
        }
      }
      const helperData = minMint !== undefined ? encodeTransformer(market, minMint, quote.extraHelperData) : "0x";
      const value = BigInt(quote.value || "0");

      return initialDepositBn > 0n
        ? contractCall({
            address: ALE,
            abi: F2_ALE_ABI,
            functionName: "depositAndLeveragePosition",
            args: [
              initialDepositBn,
              dolaToBorrowBn,
              market.address as Address,
              quote.exchangeProxy,
              quote.data,
              permit,
              helperData,
              dbrData,
              // depositCollateral: a DOLA or underlying deposit goes in as the buySellToken
              depositAsset === "collateral",
            ],
            value,
          })
        : contractCall({
            address: ALE,
            abi: F2_ALE_ABI,
            functionName: "leveragePosition",
            args: [dolaToBorrowBn, market.address as Address, quote.exchangeProxy, quote.data, permit, helperData, dbrData],
            value,
          });
    }),
  ]);
}

export async function txLeverageDown(
  market: FirmMarket,
  aleData: AleData,
  collateralToWithdraw: string,
  minDolaOut: number, // estimated DOLA out × (1 - slippage)
  extraDolaToRepay: string, // additional DOLA repaid from wallet
  slippagePerc: string,
): Promise<Hash> {
  const { address: account } = getAccount(wagmiConfig);
  if (!account) throw new Error("Wallet not connected");

  const withdrawBn = parseUnits(collateralToWithdraw, market.decimals);
  const extraDolaBn = parseUnits(extraDolaToRepay || "0", 18);
  const minDolaBn = parseUnits(minDolaOut.toFixed(18), 18);

  const debtNow = async () =>
    (await readContract(wagmiConfig, {
      address: market.address as Address,
      abi: F2_MARKET_ABI,
      functionName: "debts",
      args: [account],
    })) as bigint;
  // the ALE repays the sale's DOLA and the extra DOLA together, and a repayment past the
  // debt reverts: extra DOLA covering it all is refused before anything is approved or signed
  const checkExtra = (debt: bigint) => {
    if (extraDolaBn > 0n && extraDolaBn >= debt) {
      throw new Error("The DOLA you add already repays the whole debt: repay without deleveraging.");
    }
  };
  if (extraDolaBn > 0n) checkExtra(await debtNow());

  return sendTxCalls([
    // the ALE pulls the extra DOLA repayment from the user's wallet
    approval(DOLA, ALE, extraDolaBn),
    // quoted and signed once the approval is confirmed
    deferred(async () => {
      // the debt as it's sent: the sale repays at most what the extra DOLA leaves of it,
      // the rest of the sale going to the wallet
      const userDebt = await debtNow();
      checkExtra(userDebt);
      const debtLeft = userDebt - extraDolaBn;
      const dolaToRepay = minDolaBn > debtLeft ? debtLeft : minDolaBn;

      // quote: sell collateral → DOLA
      let quote: AleQuote;
      if (market.isAleWithoutSwap) {
        quote = { data: "0x", allowanceTarget: zeroAddress, exchangeProxy: zeroAddress, value: "0" };
      } else {
        const sellToken = swapTokenFor(market, aleData);
        // a vault's helper redeems the withdrawn shares: sell the underlying that yields,
        // rounded down so the swap never asks for more than it gets
        const rate = swapsUnderlying(market, aleData) ? await fetchUnderlyingExRateRaw(market) : null;
        const sellAmount = rate === null ? withdrawBn : (withdrawBn * rate) / 10n ** BigInt(market.decimals);
        quote = await getAleSellQuote(DOLA, sellToken, sellAmount.toString(), slippagePerc, false);
        if (!quote?.data || quote.msg) {
          throw new Error(quote?.validationErrors?.length ? `Swap validation failed: ${quote.validationErrors[0].field} ${quote.validationErrors[0].reason}` : "Getting a swap quote failed");
        }
        // Quoted again as it's sent, the swap enforces this quote's minimum, all that protects
        // what the sale gives over the debt (the ALE only checks it covers the repayment).
        // Like a Safe's, it can't fall short of the minimum shown past the slippage: the
        // form then shows the new figures, for the user to check first
        const slippageBps = BigInt(Math.round((parseFloat(slippagePerc) || 0) * 100));
        const lessSlippage = (amount: bigint) => (amount * (10_000n - slippageBps)) / 10_000n;
        const quotedOut = BigInt(quote.swapAmountOut || quote.buyAmount || "0");
        if (quotedOut > 0n && lessSlippage(quotedOut) < lessSlippage(minDolaBn)) {
          const queries = getQueryClient();
          void queries.invalidateQueries({ queryKey: ["firm", "leverage-down"] });
          void queries.invalidateQueries({ queryKey: ["firm", "cover-debt"] });
          throw new Error("Prices moved since the figures shown: check the new ones, then try again.");
        }
      }

      const sig = await getFirmSignature(market.address as Address, withdrawBn, "WithdrawOnBehalf", ALE);
      const permit = { deadline: sig.deadline, v: sig.v, r: sig.r, s: sig.s };

      let helperData: Hex = "0x";
      if (aleData.buySellToken !== zeroAddress && market.aleTransformerType) {
        // sDOLA-paired pools pay out sDOLA: the transformer min must be in sDOLA units
        let minForTransformer = minDolaBn;
        if (market.nonProxySwapType?.includes("sDOLA")) {
          const sDolaExRate = await getSDolaExRate();
          if (!sDolaExRate) throw new Error("Could not fetch the sDOLA exchange rate");
          minForTransformer = parseUnits((minDolaOut / sDolaExRate).toFixed(18), 18);
        }
        console.log(minForTransformer.toString())
        helperData = encodeTransformer(market, minForTransformer, quote.extraHelperData);
      }

      return contractCall({
        address: ALE,
        abi: F2_ALE_ABI,
        functionName: "deleveragePosition",
        args: [
          dolaToRepay,
          market.address as Address,
          quote.exchangeProxy,
          withdrawBn,
          quote.data,
          permit,
          helperData,
          // dbr sell data if any
          { amountIn: 0n, minOut: 0n, dola: extraDolaBn },
        ],
        value: BigInt(quote.value || "0"),
      });
    }),
  ]);
}
