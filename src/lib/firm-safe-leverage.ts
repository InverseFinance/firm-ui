// Leverage and deleverage for a Safe, as one batch of plain calls.
//
// The ALE flash-mints DOLA and borrows (or withdraws) on the user's behalf with an
// EIP-712 permit the market checks with ecrecover, which a Safe can't sign. A
// whitelisted Safe can call the market itself though, and the ALE's LP helpers
// are open to anyone, so the same position is reached by looping inside one Safe
// transaction (an EIP-5792 batch): borrow what the collateral allows, convert that
// DOLA to collateral and deposit it with the helper, borrow again against the
// larger collateral, and so on to the target. Deleveraging withdraws what the debt
// allows, converts it to DOLA and repays, round after round.
//
// Where the ALE swaps DOLA for the collateral through an aggregator instead, each
// round swaps it from the Safe itself, with swap data built for the Safe (see
// "Swap rounds" below).
//
// Amounts are fixed when the batch is built. Every round keeps a margin under the
// credit limit for prices moving until the Safe's owners execute it, and the batch
// is simulated before it's proposed: one that would revert isn't sent.
import { getAccount, readContract } from "@wagmi/core";
import {
  BaseError,
  concat,
  createPublicClient,
  encodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  encodePacked,
  ExecutionRevertedError,
  fallback,
  http,
  maxUint256,
  formatUnits,
  parseAbi,
  size,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { mainnet } from "viem/chains";
import { rpcTransports, wagmiConfig } from "@/lib/wagmi";
import { getQueryClient } from "@/lib/query-client";
import { ERC20_ABI, F2_ESCROW_ABI, F2_MARKET_ABI, F2_ORACLE_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { nonProxySwapEstimate, SDOLA_ADDRESS } from "@/lib/curve-lp";
import { approxDbrAndDolaNeeded, buyDbrSteps, DEFAULT_DBR_BUY_SLIPPAGE } from "@/lib/firm-tx";
import { approval, contractCall, sendTxCalls, type TxCall, type TxStep } from "@/lib/tx-send";
import {
  encodeTransformer,
  getAleSellQuote,
  PRICE_IMPACT_WARN_PERC,
  type AleData,
  type AleQuote,
  type AleRouteHop,
  type AleSwapFor,
} from "@/lib/firm-ale";
import type { FirmMarket } from "@/types/firm";

const DOLA = ADDRESSES.DOLA as Address;
const WAD = 10n ** 18n;
const BPS = 10_000n;

/** Most borrow-and-deposit (or withdraw-and-repay) rounds in one Safe transaction (a round takes up to ~700k gas). */
export const SAFE_MAX_ROUNDS = 20;
/** The same with swaps, an aggregator's swap taking up to ~1.5M gas. */
export const SAFE_MAX_SWAP_ROUNDS = 8;
/** Each round leaves this much of the credit limit unused (0.25%): prices can move before the owners execute it. */
export const SAFE_ROUND_MARGIN_BPS = 25n;
/** How long a Safe's swap data is built to last (KyberSwap's deadline): what its owners have to execute it. */
export const SAFE_SWAP_VALIDITY_S = 600;
// a swap market's collateral, unless a stablecoin, can move more than SAFE_ROUND_MARGIN_BPS in that time
const swapRoundMarginBps = (market: FirmMarket) => (market.underlying?.isStable ? SAFE_ROUND_MARGIN_BPS : 100n);
// past this the batch wouldn't fit in a transaction (a block's tx gas cap is 2^24)
const MAX_BATCH_GAS = 15_000_000n;

// the ALE's LP helpers, as anyone can call them: DOLA in for collateral deposited
// for `recipient`, or collateral in (pulled from the caller) for DOLA sent to `recipient`
const HELPER_ABI = parseAbi([
  "function convertToCollateralAndDeposit(uint256 assets, address recipient, bytes data) returns (uint256)",
  "function convertFromCollateral(uint256 amount, address recipient, bytes data) returns (uint256)",
]);

const VAULT_ABI = parseAbi(["function pricePerShare() view returns (uint256)"]);
const ERC4626_ABI = parseAbi(["function convertToAssets(uint256 shares) view returns (uint256)"]);

/** A Safe leverage that can't be done as one batch, with what to do about it. */
export class SafeLeverageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafeLeverageError";
  }
}

/** The swap service had no route for a swap, asked a few times. */
class NoSwapRouteError extends SafeLeverageError {}

export type SafeLeveragePlan = {
  /** borrow-and-deposit, or withdraw-and-repay, rounds */
  rounds: number;
  steps: TxStep[];
  /** up: collateral the conversions deposit at least; down: DOLA they give at least */
  minOut: bigint;
  /** down: the debt it repays (the extra DOLA from the wallet included) */
  repaid: bigint;
  /** the batch's gas, from its simulation (undefined when the RPC can't simulate) */
  gas?: bigint;
  /** aggregator markets: its rounds' swaps */
  swap?: SafeSwapInfo;
  /** DBR can be the only swap in a helper-based batch */
  dbrDeadline?: number;
};

export type SafeSwapInfo = {
  /** the aggregators its swaps go through, as the ale-proxy names them, in the rounds' order */
  aggregators: string[];
  /** unix seconds the swap data was built at, and the deadline it was built with */
  quotedAt: number;
  deadline: number;
  /** unix seconds the batch was simulated to still go through until, when the RPC can tell */
  validUntil?: number;
  /** what the swaps are expected to give over what the batch uses of it (their minimums,
   *  or the debt left to repay), staying in the Safe: collateral (or its underlying) up,
   *  DOLA down, in units */
  idle: number;
  idleSymbol: string;
  /** whether the form takes what stays as a deposit (not an underlying it can't deposit) */
  idleDepositable: boolean;
  /** what the conversions' margins leave in the Safe too (a vault's underlying, or its
   *  shares), at today's rates, in units */
  leftovers: { amount: number; symbol: string }[];
  /** the trade, in units, for its price impact: DOLA swapped and the collateral expected
   *  for it (up), or collateral sold and the DOLA expected (down) */
  dola: number;
  collateral: number;
};

/** Whether a Safe can leverage this market as a batch (see the top of this file). */
export const supportsSafeLeverage = (market: FirmMarket, aleData?: AleData) =>
  supportsHelperRounds(market, aleData) || supportsSwapRounds(market, aleData);

// the ALE converts DOLA through its LP helper, which anyone can call
const supportsHelperRounds = (market: FirmMarket, aleData?: AleData) =>
  !!market.isAleWithoutSwap && market.aleTransformerType === "marketAddressAndAmount" && !!aleData?.isTransformToDola;

/**
 * The ALE swaps DOLA through an aggregator: straight for the collateral, or for a
 * vault's underlying its helper converts (st-yCRV's yCRV, sSwanUSD's SwanUSD). Not
 * Pendle's markets, whose helper swaps through Pendle.
 */
export const supportsSwapRounds = (market: FirmMarket, aleData?: AleData) => {
  if (market.isAleWithoutSwap || market.isPendle || !aleData?.useProxy || aleData.buySellToken === zeroAddress) return false;
  if (aleData.buySellToken.toLowerCase() === market.collateral.toLowerCase()) return aleData.helper === zeroAddress;
  // a vault's helper, which only deposits into it or redeems from it, can't slip: the
  // rounds give it no minimum, so not one whose data takes one (converting through a pool)
  return (
    aleData.helper !== zeroAddress &&
    (!!market.isERC4626Collateral || !!market.underlyingWithPricePerShare) &&
    (!market.aleTransformerType || market.aleTransformerType === "marketAddress")
  );
};

const lessBps = (amount: bigint, bps: bigint) => (amount * (BPS - bps)) / BPS;
const slippageBps = (slippagePerc: string) => BigInt(Math.round((parseFloat(slippagePerc) || 0) * 100));
const min = (a: bigint, b: bigint) => (a < b ? a : b);

type MarketState = {
  /** the oracle price the market lends against, as Market.sol reads it (1e18 = 1 DOLA per collateral unit) */
  price: bigint;
  cfBps: bigint;
  deposits: bigint;
  debt: bigint;
  /** yearn vault collateral: LP per share (1e18), else undefined */
  pricePerShare?: bigint;
  /** sDOLA-paired pools: DOLA per sDOLA (1e18), else undefined */
  sDolaRate?: bigint;
};

/** The position and prices right now, read from the chain (never the API's minutes-old figures). */
async function readMarketState(market: FirmMarket, account: Address): Promise<MarketState> {
  const address = market.address as Address;
  const [cfBps, debt, escrow, oracle] = await Promise.all([
    readContract(wagmiConfig, { address, abi: F2_MARKET_ABI, functionName: "collateralFactorBps" }),
    readContract(wagmiConfig, { address, abi: F2_MARKET_ABI, functionName: "debts", args: [account] }),
    readContract(wagmiConfig, { address, abi: F2_MARKET_ABI, functionName: "escrows", args: [account] }),
    readContract(wagmiConfig, { address, abi: F2_MARKET_ABI, functionName: "oracle" }),
  ]);
  const [deposits, price, pricePerShare, sDolaRate] = await Promise.all([
    escrow === zeroAddress
      ? 0n
      : readContract(wagmiConfig, { address: escrow, abi: F2_ESCROW_ABI, functionName: "balance" }),
    readContract(wagmiConfig, {
      address: oracle,
      abi: F2_ORACLE_ABI,
      functionName: "viewPrice",
      args: [market.collateral as Address, cfBps],
    }),
    market.underlyingWithPricePerShare
      ? readContract(wagmiConfig, { address: market.collateral as Address, abi: VAULT_ABI, functionName: "pricePerShare" })
      : undefined,
    market.nonProxySwapType?.includes("sDOLA")
      ? readContract(wagmiConfig, { address: SDOLA_ADDRESS, abi: ERC4626_ABI, functionName: "convertToAssets", args: [WAD] })
      : undefined,
  ]);
  if (!price || !cfBps) throw new SafeLeverageError("This market isn't lending right now.");
  return { price, cfBps, deposits, debt, pricePerShare, sDolaRate };
}

// Market.sol's own math, rounding included
const creditLimit = (s: MarketState, deposits: bigint) => ((deposits * s.price) / WAD) * s.cfBps / BPS;
const minimumCollateral = (s: MarketState, debt: bigint) =>
  debt === 0n ? 0n : ((debt * WAD) / s.price) * BPS / s.cfBps;
// what a round may borrow up to, and the collateral a round's withdrawal must leave, with the margin
const borrowRoom = (s: MarketState, deposits: bigint, debt: bigint, marginBps = SAFE_ROUND_MARGIN_BPS) =>
  lessBps(creditLimit(s, deposits), marginBps) - debt;
const withdrawRoom = (s: MarketState, deposits: bigint, debt: bigint, marginBps = SAFE_ROUND_MARGIN_BPS) => {
  if (debt === 0n) return deposits;
  const floor = (minimumCollateral(s, debt) * (BPS + marginBps)) / BPS;
  return deposits > floor ? deposits - floor : 0n;
};

// vault shares <-> root LP, each rounded against us: a little less than the vault gives
const sharesOf = (s: MarketState, lp: bigint) => (s.pricePerShare ? (lp * WAD) / (s.pricePerShare + 1n) : lp);
const lpOf = (s: MarketState, shares: bigint) => (s.pricePerShare ? (shares * s.pricePerShare) / WAD : shares);

const sDolaFloat = (s: MarketState) => (s.sDolaRate ? Number(s.sDolaRate) / 1e18 : undefined);

/** The helper's transformer data: the market and the conversion's minimum out. */
const helperData = (market: FirmMarket, minOut: bigint) =>
  encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [market.address as Address, minOut]);

/** Root LP the pool mints for each cumulative DOLA amount (0 for 0). */
const lpForDola = (market: FirmMarket, aleData: AleData, s: MarketState, amounts: bigint[]) =>
  Promise.all(amounts.map((amount) => (amount > 0n ? nonProxySwapEstimate(market, aleData, amount, true, sDolaFloat(s)) : 0n)));

/** DOLA the pool pays for each cumulative collateral amount withdrawn (0 for 0). */
const dolaForCollateral = (market: FirmMarket, aleData: AleData, s: MarketState, amounts: bigint[]) =>
  Promise.all(
    amounts.map((amount) =>
      amount > 0n ? nonProxySwapEstimate(market, aleData, lpOf(s, amount), false, sDolaFloat(s)) : 0n,
    ),
  );

const cumulative = (start: bigint, chunks: bigint[]) => {
  const sums = [start];
  for (const chunk of chunks) sums.push(sums[sums.length - 1] + chunk);
  return sums;
};

function requireAccount(): Address {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Wallet not connected");
  return address;
}

// ---------------------------------------------------------------------------
// Leverage up
// ---------------------------------------------------------------------------

export type SafeLeverageUpParams = {
  market: FirmMarket;
  aleData: AleData;
  /** collateral deposited first, or DOLA converted first when depositIsDola, or the
   *  vault's underlying when depositIsUnderlying (aggregator markets swapping it) */
  initialDeposit: bigint;
  depositIsDola: boolean;
  depositIsUnderlying?: boolean;
  /** DOLA borrowed for the boost, in all */
  borrow: bigint;
  /** DBR auto-buy for that many days: its cost borrowed on top, after the last deposit, and swapped for DBR */
  dbrDays?: number;
  slippagePerc: string;
  minDebt: number;
  /** sending: the minimum of the plan shown, which the one sized again then can't fall short of past the slippage */
  shownMinOut?: bigint;
};

/**
 * The most a Safe can borrow for a boost in SAFE_MAX_ROUNDS rounds (or
 * SAFE_MAX_SWAP_ROUNDS swapping ones), for the slider's range: the planner's rounds
 * on the oracle price and the slippage (a hair under, the pool's rates being a
 * little off), where the planner then sizes them on the pool's or the swaps' rates.
 */
export function safeMaxBoostBorrow(
  market: FirmMarket,
  deposits: number,
  debt: number,
  slippagePerc: string,
  swapRounds = false,
): number {
  const { price, collateralFactor } = market;
  if (!price || !collateralFactor) return 0;
  const keep = 1 - Number(swapRounds ? swapRoundMarginBps(market) : SAFE_ROUND_MARGIN_BPS) / 10_000;
  const collateralPerDola = ((1 - (parseFloat(slippagePerc) || 0) / 100) * 0.995) / price;
  let col = deposits;
  let owed = debt;
  let borrowed = 0;
  for (let round = 0; round < (swapRounds ? SAFE_MAX_SWAP_ROUNDS : SAFE_MAX_ROUNDS); round++) {
    const room = col * price * collateralFactor * keep - owed;
    if (room <= 0) break;
    borrowed += room;
    owed += room;
    col += room * collateralPerDola;
  }
  return borrowed;
}

/**
 * The rounds that borrow `borrow` DOLA into collateral for the connected Safe:
 * each borrows what the collateral so far allows (with the margin), the helper
 * converts it and deposits the collateral, until it's all borrowed. Sized on the
 * pool's rate at the end of the whole conversion, the least any round gets; each
 * round's minimum out is then its share of the pool's estimate for the cumulative
 * amounts, less the slippage.
 */
export async function planSafeLeverageUp(p: SafeLeverageUpParams, account = requireAccount()): Promise<SafeLeveragePlan> {
  const { market, aleData } = p;
  if (supportsSwapRounds(market, aleData)) return planSwapLeverageUp(p, account);
  if (!supportsHelperRounds(market, aleData)) throw new SafeLeverageError("Leverage from a Safe isn't supported on this market.");
  const s = await readMarketState(market, account);
  const slip = slippageBps(p.slippagePerc);
  const dolaDeposit = p.depositIsDola ? p.initialDeposit : 0n;
  const collateralDeposit = p.depositIsDola ? 0n : p.initialDeposit;
  const total = dolaDeposit + p.borrow;
  if (p.borrow <= 0n) throw new SafeLeverageError("Nothing to borrow.");
  // the DBR's cost, priced now (the helper would at the ALE's call)
  const dbr = p.dbrDays
    ? await approxDbrAndDolaNeeded(p.borrow, p.dbrDays, DEFAULT_DBR_BUY_SLIPPAGE).then((approx) => ({
        dolaIn: approx.dolaForDbrWithSlippage,
        minDbr: approx.minDbr,
      }))
    : undefined;

  // the least collateral a DOLA buys in any round: the pool's marginal rate at the very end
  const [lpBefore, lpTotal] = await lpForDola(market, aleData, s, [(total * 99n) / 100n, total]);
  const lastPercent = total - (total * 99n) / 100n;
  const sharesPerDola = lessBps((sharesOf(s, lpTotal - lpBefore) * WAD) / lastPercent, slip);

  const minDebt = BigInt(Math.round(p.minDebt)) * WAD;
  const plan = (rate: bigint) => {
    let deposits = s.deposits + collateralDeposit + (dolaDeposit * rate) / WAD;
    let debt = s.debt;
    let remaining = p.borrow;
    const rounds: bigint[] = [];
    while (remaining > 0n) {
      if (rounds.length >= SAFE_MAX_ROUNDS) {
        throw new SafeLeverageError(
          `This leverage takes more than ${SAFE_MAX_ROUNDS} borrow rounds, too many for one Safe transaction: lower the leverage.`,
        );
      }
      const room = borrowRoom(s, deposits, debt);
      if (room <= 0n) throw new SafeLeverageError("Not enough free borrowing power to leverage from a Safe.");
      const round = min(remaining, room);
      // the borrow controller denies a borrow leaving the debt under the market's minimum
      if (debt + round < minDebt) {
        throw new SafeLeverageError(
          `A Safe leverages in rounds, and the first one would borrow less than the ${p.minDebt.toLocaleString()} DOLA minimum debt: deposit more collateral.`,
        );
      }
      rounds.push(round);
      debt += round;
      remaining -= round;
      deposits += (round * rate) / WAD;
    }
    if (dbr && borrowRoom(s, deposits, debt) < dbr.dolaIn) {
      throw new SafeLeverageError("Not enough borrowing power left for the DBR purchase: lower the leverage.");
    }
    return rounds;
  };

  // each conversion's minimum (the DOLA deposit's first, if any): its share of the
  // pool's estimate for the cumulative amounts
  const minimums = async (rounds: bigint[]) => {
    const sums = cumulative(dolaDeposit, rounds);
    const lps = await lpForDola(market, aleData, s, dolaDeposit > 0n ? [0n, ...sums] : sums);
    return lps.slice(1).map((lp, i) => lessBps(lp - lps[i], slip));
  };

  // concave conversions give every round at least the final rate; if rounding says
  // otherwise, sized again a hair more cautiously
  let rate = sharesPerDola;
  for (let attempt = 0; attempt < 3; attempt++) {
    const rounds = plan(rate);
    const minLps = await minimums(rounds);
    const [depositMinLp, ...roundMinLps] = dolaDeposit > 0n ? minLps : [0n, ...minLps];

    let deposits = s.deposits + collateralDeposit + sharesOf(s, depositMinLp);
    let debt = s.debt;
    const holds = rounds.every((round, i) => {
      const fits = borrowRoom(s, deposits, debt) >= round;
      debt += round;
      deposits += sharesOf(s, roundMinLps[i]);
      return fits;
    });
    if (!holds || (dbr && borrowRoom(s, deposits, debt) < dbr.dolaIn)) {
      rate = lessBps(rate, 50n);
      continue;
    }

    const steps: TxStep[] = [
      approval(market.collateral as Address, market.address as Address, collateralDeposit),
      approval(DOLA, aleData.helper, total),
    ];
    if (collateralDeposit > 0n) {
      steps.push(
        contractCall({
          address: market.address as Address,
          abi: F2_MARKET_ABI,
          functionName: "deposit",
          args: [account, collateralDeposit],
        }),
      );
    }
    if (dolaDeposit > 0n) {
      steps.push(
        contractCall({
          address: aleData.helper,
          abi: HELPER_ABI,
          functionName: "convertToCollateralAndDeposit",
          args: [dolaDeposit, account, helperData(market, depositMinLp)],
        }),
      );
    }
    rounds.forEach((round, i) => {
      steps.push(
        contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "borrow", args: [round] }),
        contractCall({
          address: aleData.helper,
          abi: HELPER_ABI,
          functionName: "convertToCollateralAndDeposit",
          args: [round, account, helperData(market, roundMinLps[i])],
        }),
      );
    });
    const dbrDeadline = dbr ? (await chainTime()) + SAFE_SWAP_VALIDITY_S : undefined;
    if (dbr && dbrDeadline) {
      steps.push(
        contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "borrow", args: [dbr.dolaIn] }),
        ...(await buyDbrSteps(dbr.dolaIn, dbr.minDbr, account, dbrDeadline)),
      );
    }
    const minOut = sharesOf(s, depositMinLp) + roundMinLps.reduce((sum, lp) => sum + sharesOf(s, lp), 0n);
    return { rounds: rounds.length, steps, minOut, repaid: 0n, dbrDeadline };
  }
  throw new SafeLeverageError("The pool's rates kept moving while sizing the rounds: try again.");
}

// ---------------------------------------------------------------------------
// Deleverage
// ---------------------------------------------------------------------------

export type SafeLeverageDownParams = {
  market: FirmMarket;
  aleData: AleData;
  /** collateral withdrawn and sold, in all */
  sell: bigint;
  /** DOLA repaid from the wallet first */
  extraDola: bigint;
  slippagePerc: string;
  /** the sale is meant to repay the whole debt: sized up where the Safe's swaps give less than quoted */
  repayAll?: boolean;
  /** sending: the minimum of the plan shown, which the one sized again then can't fall short of past the slippage */
  shownMinOut?: bigint;
};

/**
 * The rounds that sell `sell` collateral for the connected Safe's debt: each
 * withdraws what the debt left allows (with the margin), the helper converts it to
 * DOLA, and that repays the debt, which frees more collateral for the next. DOLA
 * past the debt stays in the Safe, as the ALE would send it there.
 */
export async function planSafeLeverageDown(p: SafeLeverageDownParams, account = requireAccount()): Promise<SafeLeveragePlan> {
  const { market, aleData } = p;
  if (supportsSwapRounds(market, aleData)) return planSwapLeverageDown(p, account);
  if (!supportsHelperRounds(market, aleData)) throw new SafeLeverageError("Deleverage from a Safe isn't supported on this market.");
  const s = await readMarketState(market, account);
  const slip = slippageBps(p.slippagePerc);
  if (p.sell <= 0n) throw new SafeLeverageError("Nothing to sell.");
  if (p.sell > s.deposits) throw new SafeLeverageError("That's more than your deposited collateral.");
  if (p.extraDola > s.debt) throw new SafeLeverageError("The extra DOLA repaid exceeds your debt.");
  const debtAfterExtra = s.debt - p.extraDola;

  // the least DOLA a unit of collateral gives in any round: the pool's marginal rate at the very end
  const [dolaBefore, dolaTotal] = await dolaForCollateral(market, aleData, s, [(p.sell * 99n) / 100n, p.sell]);
  const lastPercent = p.sell - (p.sell * 99n) / 100n;
  const dolaPerCollateral = lessBps(((dolaTotal - dolaBefore) * WAD) / lastPercent, slip);

  const plan = (rate: bigint) => {
    let deposits = s.deposits;
    let debt = debtAfterExtra;
    let remaining = p.sell;
    const rounds: bigint[] = [];
    while (remaining > 0n) {
      if (rounds.length >= SAFE_MAX_ROUNDS) {
        throw new SafeLeverageError(
          `This takes more than ${SAFE_MAX_ROUNDS} withdraw rounds, too many for one Safe transaction: deleverage in smaller steps, or repay some debt from the wallet first.`,
        );
      }
      const room = withdrawRoom(s, deposits, debt);
      if (room <= 0n) {
        throw new SafeLeverageError("Your debt leaves no collateral to withdraw: repay some debt from the wallet first.");
      }
      const round = min(remaining, room);
      rounds.push(round);
      deposits -= round;
      remaining -= round;
      debt -= min((round * rate) / WAD, debt);
    }
    return rounds;
  };

  // the pool pays sDOLA on the sDOLA-paired ones, which the helper redeems: the
  // minimum is in the pool's coin, the repayment in what redeeming it gives at least
  const poolMin = (dola: bigint) => (s.sDolaRate ? (dola * WAD) / s.sDolaRate : dola);
  const dolaFromPoolMin = (min: bigint) => (s.sDolaRate ? (min * s.sDolaRate) / WAD : min);

  let rate = dolaPerCollateral;
  for (let attempt = 0; attempt < 3; attempt++) {
    const rounds = plan(rate);
    const sums = cumulative(0n, rounds);
    const outs = await dolaForCollateral(market, aleData, s, sums);
    const minOuts = outs.slice(1).map((dola, i) => poolMin(lessBps(dola - outs[i], slip)));

    // the withdrawals must hold with the actual repayments
    let deposits = s.deposits;
    let debt = debtAfterExtra;
    const repays: bigint[] = [];
    const holds = rounds.every((round, i) => {
      const fits = withdrawRoom(s, deposits, debt) >= round;
      deposits -= round;
      const repay = min(dolaFromPoolMin(minOuts[i]), debt);
      repays.push(repay);
      debt -= repay;
      return fits;
    });
    if (!holds) {
      rate = lessBps(rate, 50n);
      continue;
    }

    const repaid = p.extraDola + repays.reduce((sum, r) => sum + r, 0n);
    const steps: TxStep[] = [
      approval(market.collateral as Address, aleData.helper, p.sell),
      approval(DOLA, market.address as Address, repaid),
    ];
    if (p.extraDola > 0n) {
      steps.push(
        contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "repay", args: [account, p.extraDola] }),
      );
    }
    rounds.forEach((round, i) => {
      steps.push(
        contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "withdraw", args: [round] }),
        contractCall({
          address: aleData.helper,
          abi: HELPER_ABI,
          functionName: "convertFromCollateral",
          args: [round, account, helperData(market, minOuts[i])],
        }),
      );
      if (repays[i] > 0n) {
        steps.push(
          contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "repay", args: [account, repays[i]] }),
        );
      }
    });
    const minOut = minOuts.reduce((sum, m) => sum + dolaFromPoolMin(m), 0n);
    return { rounds: rounds.length, steps, minOut, repaid };
  }
  throw new SafeLeverageError("The pool's rates kept moving while sizing the rounds: try again.");
}

// ---------------------------------------------------------------------------
// Swap rounds (aggregator markets)
// ---------------------------------------------------------------------------
//
// Where the ALE swaps DOLA for the collateral through an aggregator (KyberSwap or
// Enso, whichever quotes best), a round borrows, swaps the DOLA from the Safe with
// swap data the ale-proxy builds for it, and deposits what the swap gives at least:
// a batch's amounts are fixed when it's built, so what a swap gives over its
// minimum stays in the Safe. Deleveraging withdraws, swaps the collateral and
// repays the swap's minimum. Where the ALE swaps a vault's underlying instead, its
// helper converts it: it deposits the shares the swap's minimum mints, and redeems
// the withdrawn shares for the underlying the round then swaps (SwapConversion).
//
// Aggregator quotes vary from one call to the next, so the rounds are quoted one
// after another, each sized on what the ones before it give at least, and all
// through the aggregator the first one goes through: one router to approve, and
// quotes that compare. A round's swap runs after the earlier ones moved the prices,
// so its slippage is the user's plus what they cost it: its quote alone, against
// the quote for everything swapped up to it less the one for what came before.
// Simulated after them, it's then built again until its minimum sits the user's
// slippage under what it gives there (and SWAP_ROUND_MARGIN_BPS): a looser one would
// leave the difference to whoever trades around the batch, a tighter one revert at a
// smaller move than the user allows.
//
// Each round is routed alone, so they all go through the pools best for its size on
// today's prices: in a thin one, the earlier rounds drain it for the next. A round
// that can't go through anymore is routed around the pool they sent the most through
// (an aggregator's own names for it, from the routes it gives), then the next one
// (MAX_SWAP_REROUTES), the next rounds too, as long as what it gives then holds up
// against its own quote as they weren't (MAX_REROUTED_IMPACT_BPS). An aggregator
// that can't route around a pool (Enso) hands that round and the next ones to
// KyberSwap, which can; a vault KyberSwap doesn't route is swapped through an
// underlying it does, the Safe going in and out of the vaults itself (vaultPath).
//
// KyberSwap's swap data stops at a deadline, SAFE_SWAP_VALIDITY_S away. Enso's has
// none of its own (a batch through it can go through later, its minimums holding),
// but its routes can expire sooner, which the batch's simulation ahead in time finds
// (see swapBatchValidUntil): the Safe's owners are given until then to execute it.

const AGGREGATOR_NAMES: Record<string, string> = { kyberswap: "KyberSwap", enso: "Enso" };
export const aggregatorName = (aggregator: string) => AGGREGATOR_NAMES[aggregator] ?? aggregator;
/** The aggregators a batch's swaps go through, by name ("Enso and KyberSwap"). */
export const aggregatorsName = (aggregators: string[]) => aggregators.map(aggregatorName).join(" and ");

// a round's first build, on top of the earlier rounds' price impact, for the routes
// differing between quotes
const SWAP_ROUND_BUFFER_BPS = 5n;
// where its minimum ends up, over the user's slippage, under what its swap gives in
// the simulation: this, built again while it lands over SWAP_ROUND_LOOSER_BPS looser
// (left to a trade around the batch to take, past the user's slippage) or
// SWAP_ROUND_TIGHTER_BPS tighter (reverting at a smaller move than the user allows)
const SWAP_ROUND_MARGIN_BPS = 1n;
const SWAP_ROUND_LOOSER_BPS = 1n;
const SWAP_ROUND_TIGHTER_BPS = 3n;
// a round's swap is built this many times at most, its probes aside
const SWAP_ROUND_ATTEMPTS = 4;
// past this a round's swap moves the price too much to go on
const MAX_SWAP_SLIPPAGE_BPS = 1_000n;
// a round past it, its route's pools drained by the rounds before it, is routed around
// them, one at a time (the most drained first) and this many at most...
const MAX_SWAP_REROUTES = 2;
// ...as long as what it gives then, after the rounds before it, isn't more than the
// form's price impact warning under its own quote as they weren't
const MAX_REROUTED_IMPACT_BPS = BigInt(Math.round(PRICE_IMPACT_WARN_PERC * 100));

type SwapRound = {
  amountIn: bigint;
  /** what the swap gives at least */
  minOut: bigint;
  /** what it's expected to give, after the rounds before it */
  expectedOut: bigint;
  aggregator: string;
  /** the router pulling the tokens in */
  spender: Address;
  call: TxCall;
  /** the aggregator's quote for everything swapped up to this round included */
  quotedUpTo: bigint;
  /** the route its swap goes through, as the aggregator describes it */
  route?: AleRouteHop[];
};

/**
 * Where a batch's rounds swap, from their aggregator's routes: what each venue took
 * from the rounds so far (in the token sold), and the venues the next rounds are
 * routed around, drained by the earlier ones. A venue is a pool where the aggregator
 * can route around one (KyberSwap), a whole protocol otherwise (Enso). `poolsUnknown`:
 * some rounds went through an aggregator that doesn't say its pools.
 */
type SwapVenues = { used: Map<string, bigint>; excluded: Set<string>; poolsUnknown: boolean };
const newSwapVenues = (): SwapVenues => ({ used: new Map(), excluded: new Set(), poolsUnknown: false });

const POOL_EXCLUDING_AGGREGATORS = new Set(["kyberswap"]);
// the hops that trade: Enso's others deposit, redeem, wrap..., which the route can't do without
const TRADING_HOP_ACTIONS = new Set(["swap", "encodedswap"]);

/** What a round's route sends through each venue it trades in, of the `amount` it sells. */
function routeVenues(route: AleRouteHop[] | undefined, aggregator: string, amount: bigint): Map<string, bigint> {
  const venues = new Map<string, bigint>();
  if (!route?.length) return venues;
  if (POOL_EXCLUDING_AGGREGATORS.has(aggregator)) {
    // its hops chain through other tokens, split over pools at each step: what reaches
    // a token is what the hops into it carry, shared by the hops out of it as they take it
    const hops = route.map((hop) => ({ hop, from: hop.tokenIn[0], to: hop.tokenOut[0], amountIn: Number(hop.amountIn || 0) }));
    const outflow = new Map<string, number>();
    for (const { from, amountIn } of hops) outflow.set(from, (outflow.get(from) ?? 0) + amountIn);
    const produced = new Set(hops.map(({ to }) => to));
    const reaching = new Map<string, number>();
    const carried = hops.map(() => 0);
    // the tokens nothing in it swaps into are what it sells; a few passes settle the rest
    for (let pass = 0; pass < hops.length; pass++) {
      reaching.clear();
      hops.forEach(({ from, to }, i) => {
        if (!produced.has(from)) reaching.set(from, 1);
        reaching.set(to, (reaching.get(to) ?? 0) + carried[i]);
      });
      hops.forEach(({ from, amountIn }, i) => {
        const total = outflow.get(from) ?? 0;
        carried[i] = (reaching.get(from) ?? 0) * (total > 0 ? amountIn / total : 1);
      });
    }
    hops.forEach(({ hop }, i) => {
      const share = BigInt(Math.round(Math.min(carried[i], 1) * 1e6));
      for (const pool of hop.pools) venues.set(`pool:${pool}`, (venues.get(`pool:${pool}`) ?? 0n) + (amount * share) / 1_000_000n);
    });
    return venues;
  }
  // its swaps' protocols: not the aggregator's own steps, nor one the route also needs
  // for more than a swap (the vault it deposits in)
  const needed = new Set(route.filter((hop) => !TRADING_HOP_ACTIONS.has(hop.action)).map((hop) => hop.protocol));
  for (const hop of route) {
    if (TRADING_HOP_ACTIONS.has(hop.action) && hop.protocol !== "enso" && !needed.has(hop.protocol)) {
      venues.set(`protocol:${hop.protocol}`, amount);
    }
  }
  return venues;
}

/** The exclusions `aggregator` takes for `excluded` venues: those in its own names (the rounds can go through two). */
const exclusionsOf = (excluded: Set<string>, aggregator: string): Pick<AleSwapFor, "excludedPools" | "excludedProtocols"> => {
  const of = (kind: string) => [...excluded].filter((venue) => venue.startsWith(`${kind}:`)).map((venue) => venue.slice(kind.length + 1));
  return POOL_EXCLUDING_AGGREGATORS.has(aggregator) ? { excludedPools: of("pool") } : { excludedProtocols: of("protocol") };
};

const bpsToPerc = (bps: bigint) => (Number(bps) / 100).toString();

// The leverage engine only lets its swaps go through routers its owner allows: a
// Safe's go through no other, whatever the swap service sends
const ALE_ROUTERS_ABI = parseAbi(["function isExchangeProxy(address) view returns (bool)"]);
const aleRouters = new Map<string, Promise<boolean>>();
function aleAllowsRouter(router: Address): Promise<boolean> {
  const key = router.toLowerCase();
  const cached = aleRouters.get(key);
  if (cached) return cached;
  const allowed = readContract(wagmiConfig, {
    address: ADDRESSES.f2ale as Address,
    abi: ALE_ROUTERS_ABI,
    functionName: "isExchangeProxy",
    args: [router],
  });
  // asked again next time if the RPC failed
  allowed.catch(() => aleRouters.delete(key));
  aleRouters.set(key, allowed);
  return allowed;
}

// The aggregators answer a few requests a second (KyberSwap: 3 by default), and a
// Safe's rounds ask for several each: their requests start this far apart, a swap
// data one (a route, then its build) counting twice
const ALE_PROXY_SPACING_MS = 350;
let aleProxyNextSlot = 0;
async function paced<T>(ask: () => Promise<T>, weight: number): Promise<T> {
  const now = Date.now();
  const at = Math.max(now, aleProxyNextSlot);
  aleProxyNextSlot = at + ALE_PROXY_SPACING_MS * weight;
  if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  return ask();
}

// when one fails anyway (rate-limited, or a route not coming back), it's asked again
// after these waits
const ALE_PROXY_RETRY_MS = [1_000, 2_500, 5_000];

/** The ale-proxy's quote or swap data, asked again a few times when it has none. */
async function aleQuote(
  buyToken: Address,
  sellToken: Address,
  amount: bigint,
  slippage: bigint,
  priceOnly: boolean,
  swapFor: AleSwapFor,
): Promise<AleQuote> {
  const ask = () =>
    paced(() => getAleSellQuote(buyToken, sellToken, amount.toString(), bpsToPerc(slippage), priceOnly, swapFor), priceOnly ? 1 : 2);
  const usable = (q: AleQuote) => BigInt(q.buyAmount || "0") > 0n && (priceOnly || (!!q.data && q.data !== "0x"));
  let last: AleQuote | undefined;
  for (let attempt = 0; ; attempt++) {
    last = await ask().catch(() => last);
    if (last && usable(last)) return last;
    if (attempt >= ALE_PROXY_RETRY_MS.length) break;
    await new Promise((resolve) => setTimeout(resolve, ALE_PROXY_RETRY_MS[attempt]));
  }
  throw new NoSwapRouteError(last?.msg || "No swap route came back for the Safe's rounds: try again.");
}

/**
 * What a round's swap gives when the Safe makes it after the rounds before it, or
 * "unchecked" when those fail (the batch's own simulation then says why). Throws
 * when no RPC can run it.
 */
type SwapCheck = (swap: TxCall, spender: Address) => Promise<{ ok: true; out: bigint } | { ok: false } | "unchecked">;

async function quoteSwapRound(q: {
  sellToken: Address;
  buyToken: Address;
  amount: bigint;
  /** what the rounds before swapped, and the quote for it */
  swappedBefore: bigint;
  quotedBefore: bigint;
  slippageBps: bigint;
  account: Address;
  deadline: number;
  /** the first round's, for the next ones */
  aggregator?: string;
  /** the batch's: this round's route is added to its venues, and the ones it's routed around */
  venues: SwapVenues;
  check: SwapCheck;
}): Promise<SwapRound> {
  let aggregator = q.aggregator;
  const swapFor = (rerouted: boolean): AleSwapFor => ({
    recipient: q.account,
    deadline: q.deadline,
    aggregator,
    ...(rerouted ? exclusionsOf(q.venues.excluded, aggregator ?? "") : {}),
  });
  // every round's swap is routed on today's pools, which the rounds before it drain:
  // in a thin market, a big trade only goes through split over transactions, which
  // arbitrage refills the pools between
  const tooMuch = () =>
    new SafeLeverageError(
      q.sellToken.toLowerCase() === DOLA.toLowerCase()
        ? "Swapping this much in rounds would move the price too much: lower the amount or the leverage."
        : "Selling this much in one batch would move the price too much: deleverage part of it first (Repay & Withdraw, with Leverage), and the rest in another transaction.",
    );

  // what the earlier rounds' swaps leave this one, routed as they were: its own quote
  // (`alone`), against what everything up to it gets less what came before it got.
  // Routed around pools they drained, it's held to that quote of its own instead
  const rerouted = q.venues.excluded.size > 0;
  let startSlippage = q.slippageBps;
  let alone: bigint | undefined;
  let marginal: bigint | undefined;
  let quotedUpTo: bigint | undefined;
  // the last route the aggregator gave for it, the pools it drains told by it
  let lastRoute: AleRouteHop[] | undefined;
  if (q.swappedBefore > 0n && !rerouted) {
    const [aloneQuote, upToQuote] = await Promise.all([
      aleQuote(q.buyToken, q.sellToken, q.amount, startSlippage, true, swapFor(false)),
      aleQuote(q.buyToken, q.sellToken, q.swappedBefore + q.amount, startSlippage, true, swapFor(false)),
    ]);
    alone = BigInt(aloneQuote.buyAmount!);
    lastRoute = aloneQuote.route;
    quotedUpTo = BigInt(upToQuote.buyAmount!);
    marginal = quotedUpTo > q.quotedBefore ? quotedUpTo - q.quotedBefore : 0n;
    const impactBps = alone > marginal ? ((alone - marginal) * BPS + alone - 1n) / alone : 0n;
    startSlippage += impactBps + SWAP_ROUND_BUFFER_BPS;
  } else if (rerouted) {
    alone = BigInt((await aleQuote(q.buyToken, q.sellToken, q.amount, startSlippage, true, swapFor(false))).buyAmount!);
    startSlippage += SWAP_ROUND_BUFFER_BPS;
  }

  const build = async (slip: bigint, rerouting: boolean) => {
    const swap = await aleQuote(q.buyToken, q.sellToken, q.amount, slip, false, swapFor(rerouting));
    // an ale-proxy predating swaps for an account builds them for the ALE, which would get the output
    if (swap.recipient?.toLowerCase() !== q.account.toLowerCase()) {
      throw new SafeLeverageError("The swap service can't build swaps for a Safe yet: try again later.");
    }
    const builtBy = swap.bestProxyName;
    if (!builtBy || !swap.exchangeProxy || !swap.allowanceTarget) {
      throw new SafeLeverageError("The swap service sent incomplete swap data: try again.");
    }
    // the router the Safe calls, and the one it approves
    const allowed = await Promise.all([aleAllowsRouter(swap.exchangeProxy), aleAllowsRouter(swap.allowanceTarget)]);
    if (!allowed.every(Boolean)) {
      throw new SafeLeverageError("The swap service sent a router the leverage engine doesn't use: try again later.");
    }
    aggregator = builtBy;
    lastRoute = swap.route;
    const call: TxCall = { to: swap.exchangeProxy, data: swap.data, value: BigInt(swap.value || "0") };
    // its own minimum derives from what it was built on
    return { swap, aggregator: builtBy, call, built: BigInt(swap.swapAmountOut || swap.buyAmount!) };
  };

  // the slippage putting the swap's minimum the user's slippage and `margin` under what
  // it really gives, `out`, for swap data built on `built` (its minimum derives from
  // that): under the user's own where it gives more than it was built on
  const slippageFrom = (out: bigint, built: bigint, margin: bigint) => {
    const needed = BPS - (out * (BPS - q.slippageBps)) / built + margin;
    return needed > 1n ? needed : 1n;
  };
  // how far a slippage `looseBy` over what the swap needs lands outside the band kept
  const off = (looseBy: bigint) =>
    looseBy > SWAP_ROUND_LOOSER_BPS
      ? looseBy - SWAP_ROUND_LOOSER_BPS
      : looseBy < -SWAP_ROUND_TIGHTER_BPS
        ? -SWAP_ROUND_TIGHTER_BPS - looseBy
        : 0n;

  /**
   * Its swap, built until its minimum sits where it should, from `start`, and run
   * after the rounds before it each time; nothing when no build holds (or, routed
   * around drained pools, when what it gives falls too far under its own quote).
   */
  const buildRound = async (start: bigint, rerouting: boolean): Promise<SwapRound | undefined> => {
    let slippage = start;
    // the round holding that landed closest to it so far, the tighter one on a tie
    let closest: { round: SwapRound; looseBy: bigint } | undefined;
    const closer = (looseBy: bigint) =>
      !closest || off(looseBy) < off(closest.looseBy) || (off(looseBy) === off(closest.looseBy) && looseBy < closest.looseBy);
    for (let attempt = 0; attempt < SWAP_ROUND_ATTEMPTS && slippage <= MAX_SWAP_SLIPPAGE_BPS; attempt++) {
      const { swap, aggregator, call, built } = await build(slippage, rerouting);
      // a basis point under the swap's own minimum, for rounding: what the call after it
      // deposits or repays
      const minOut = (built * (BPS - slippage - 1n)) / BPS;
      const round = (expectedOut: bigint): SwapRound => ({
        amountIn: q.amount,
        minOut,
        expectedOut,
        aggregator,
        spender: swap.allowanceTarget,
        call,
        quotedUpTo: quotedUpTo ?? BigInt(swap.buyAmount!),
        route: swap.route,
      });
      // run after the rounds before it, as the Safe will: what it really gets then, and
      // whether its minimum holds (the quotes above can't see a thin pool the rounds share)
      const checked = await q.check(call, swap.allowanceTarget);
      if (checked === "unchecked") {
        // the batch's simulation, failing where the calls before it do, says why
        return round(alone && marginal !== undefined && marginal < alone ? (built * marginal) / alone : built);
      }
      if (checked.ok) {
        // it must pay the Safe what the call after it uses, or the Safe's own tokens would
        if (!checked.out) throw new SafeLeverageError("The swap service's swap doesn't pay the Safe: try again later.");
        if (checked.out >= minOut) {
          // routed around drained pools, through others that may be thin: not at a price
          // the form would warn about, against its own quote before the rounds
          if (rerouting && alone !== undefined && checked.out * BPS < alone * (BPS - MAX_REROUTED_IMPACT_BPS)) return;
          // a minimum further under what it gives would leave the difference to whoever
          // trades around the batch, a closer one revert at a smaller move than the user
          // allows: built again at the slippage it needs (a new quote, which can land a
          // little off again)
          const needed = slippageFrom(checked.out, built, SWAP_ROUND_MARGIN_BPS);
          const looseBy = slippage - needed;
          if (!off(looseBy)) return round(checked.out);
          if (closer(looseBy)) closest = { round: round(checked.out), looseBy };
          slippage = needed;
          continue;
        }
      }
      // its minimum doesn't hold there (or is over what it gives): what it really gets,
      // its widest minimum run the same way, sets a slippage that holds (with room for
      // the next build's route differing), tightened from there
      if (attempt === SWAP_ROUND_ATTEMPTS - 1) break;
      const probe = await build(MAX_SWAP_SLIPPAGE_BPS, rerouting);
      const probed = await q.check(probe.call, probe.swap.allowanceTarget);
      if (probed === "unchecked" || !probed.ok || !probed.out) break;
      const needed = slippageFrom(probed.out, probe.built, SWAP_ROUND_BUFFER_BPS);
      slippage = needed > slippage ? needed : slippage + SWAP_ROUND_BUFFER_BPS;
    }
    // its builds spent: the closest one that held
    return closest?.round;
  };
  // routed around drained pools, there may be no route left
  const buildRerouted = (start: bigint) =>
    buildRound(start, true).catch((err) => {
      if (err instanceof NoSwapRouteError) return undefined;
      throw err;
    });

  let round = await (rerouted ? buildRerouted(startSlippage) : buildRound(startSlippage, false));
  // past what the pools the rounds before it went through can still take: routed
  // around the one they sent the most through, of those its route goes through, then
  // the next one
  const dolaSold = q.sellToken.toLowerCase() === DOLA.toLowerCase();
  const byShare = (shares: Map<string, bigint>) => (a: string, b: string) =>
    shares.get(a)! === shares.get(b)! ? 0 : shares.get(a)! > shares.get(b)! ? -1 : 1;
  let switched = false;
  for (let reroutes = 0; !round && q.swappedBefore > 0n && reroutes < MAX_SWAP_REROUTES; ) {
    // an aggregator that can't route around a pool (Enso: only around an outside
    // aggregator it goes through, the next one likely through the same pool): KyberSwap
    // can, for this round and the next ones, where it routes the token
    if (!switched && !POOL_EXCLUDING_AGGREGATORS.has(aggregator ?? "")) {
      switched = true;
      const token = dolaSold ? q.buyToken : q.sellToken;
      if (await kyberRoutes(token, dolaSold ? "up" : "down", q.amount, q.account)) {
        aggregator = "kyberswap";
        round = await buildRerouted(q.slippageBps + SWAP_ROUND_BUFFER_BPS);
        continue;
      }
    }
    const used = q.venues.used;
    const routed = routeVenues(lastRoute, aggregator ?? "", q.amount);
    let drained = [...routed.keys()].filter((venue) => used.has(venue) && !q.venues.excluded.has(venue)).sort(byShare(used));
    // after rounds through an aggregator that doesn't say its pools, none of this one's
    // may show as used: the one its own route sends the most through, likely the same
    if (!drained.length && q.venues.poolsUnknown && POOL_EXCLUDING_AGGREGATORS.has(aggregator ?? "")) {
      drained = [...routed.keys()].filter((venue) => !q.venues.excluded.has(venue)).sort(byShare(routed));
    }
    if (!drained.length) break;
    q.venues.excluded.add(drained[0]);
    reroutes++;
    round = await buildRerouted(q.slippageBps + SWAP_ROUND_BUFFER_BPS);
  }
  if (!round) throw tooMuch();
  // where it swaps, for the rounds after it
  for (const [venue, sent] of routeVenues(round.route, round.aggregator, q.amount)) {
    q.venues.used.set(venue, (q.venues.used.get(venue) ?? 0n) + sent);
  }
  if (!POOL_EXCLUDING_AGGREGATORS.has(round.aggregator)) q.venues.poolsUnknown = true;
  return round;
}

/**
 * Checks a round's swap where it will run: the calls before it (`done`, after
 * `approvals` of everything they pull), then the swap, as the Safe (Multicall3's
 * code in its place, each call allowed to fail), reading what it pays the Safe in
 * `token`. "unchecked" when the calls before it fail (the batch's own simulation
 * then says why) or simulations are off (SKIP_SAFE_SIMULATION); throws when no RPC
 * can run it.
 */
function swapCheck(safe: Address, token: Address, approvals: (spender: Address) => TxCall[], done: () => TxCall[]): SwapCheck {
  return async (swap, spender) => {
    if (SKIP_SAFE_SIMULATION) return "unchecked";
    const code = await codeOf(MULTICALL3).catch(() => undefined);
    if (!code) throw new SafeLeverageError(UNSIMULATED);
    const balance: TxCall = { to: token, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "balanceOf", args: [safe] }) };
    const calls = [...approvals(spender), ...done(), balance, swap, balance];
    const { data } = await simulationClient
      .call({
        account: SIMULATION_SENDER,
        to: safe,
        data: encodeFunctionData({
          abi: MULTICALL3_ABI,
          functionName: "aggregate3",
          args: [calls.map((call) => ({ target: call.to, allowFailure: true, callData: call.data }))],
        }),
        stateOverride: [{ address: safe, code }],
      })
      .catch(() => ({ data: undefined }));
    if (!data) throw new SafeLeverageError(UNSIMULATED);
    const results = decodeFunctionResult({ abi: MULTICALL3_ABI, functionName: "aggregate3", data });
    if (results.slice(0, -2).some((result) => !result.success)) return "unchecked";
    const [before, swapped, after] = results.slice(-3);
    if (!swapped.success) return { ok: false };
    const read = (result: { returnData: Hex }) =>
      decodeFunctionResult({ abi: ERC20_ABI, functionName: "balanceOf", data: result.returnData }) as bigint;
    return { ok: true, out: read(after) - read(before) };
  };
}

const approveAll = (token: Address, spender: Address): TxCall => ({
  to: token,
  data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [spender, maxUint256] }),
});

/** One exact approval per router, for all it pulls. */
function routerApprovals(token: Address, rounds: SwapRound[]): TxStep[] {
  const totals = new Map<Address, bigint>();
  for (const round of rounds) totals.set(round.spender, (totals.get(round.spender) ?? 0n) + round.amountIn);
  return [...totals].map(([spender, amount]) => approval(token, spender, amount));
}

function swapInfo(
  rounds: SwapRound[],
  used: bigint[],
  deadline: number,
  idle: { decimals: number; symbol: string; depositable: boolean },
  trade: { dola: bigint; collateral: bigint; collateralDecimals: number },
  conversionsLeft: Leftover[],
): SafeSwapInfo {
  const left = rounds.reduce((sum, round, i) => sum + (round.expectedOut > used[i] ? round.expectedOut - used[i] : 0n), 0n);
  // per token, the rounds' conversions leaving some of the same ones
  const leftovers = new Map<string, Leftover>();
  for (const leftover of conversionsLeft) {
    const key = leftover.token.toLowerCase();
    const prev = leftovers.get(key);
    leftovers.set(key, prev ? { ...prev, amount: prev.amount + leftover.amount } : leftover);
  }
  return {
    aggregators: [...new Set(rounds.map((round) => round.aggregator))],
    quotedAt: deadline - SAFE_SWAP_VALIDITY_S,
    deadline,
    idle: Number(formatUnits(left, idle.decimals)),
    idleSymbol: idle.symbol,
    idleDepositable: idle.depositable,
    leftovers: [...leftovers.values()]
      .filter((leftover) => leftover.amount > 0n)
      .map((leftover) => ({ amount: Number(formatUnits(leftover.amount, leftover.decimals)), symbol: leftover.symbol })),
    dola: Number(formatUnits(trade.dola, 18)),
    collateral: Number(formatUnits(trade.collateral, trade.collateralDecimals)),
  };
}

// The ALE's vault helpers, as anyone can call them: the underlying pulled from the
// caller for the shares it mints, deposited in the market, or shares pulled from the
// caller for the underlying, sent to it. Yearn v2 vaults' (st-yCRV) deposit for the
// caller, ERC4626 vaults' (sSwanUSD) for `recipient`.
const YEARN_VAULT_HELPER_ABI = parseAbi([
  "function convertToCollateralAndDeposit(uint256 amount, bytes data) returns (uint256)",
]);
const ERC4626_VAULT_HELPER_ABI = parseAbi([
  "function convertToCollateralAndDeposit(uint256 assets, address recipient, bytes data) returns (uint256)",
]);
const VAULT_HELPER_REDEEM_ABI = parseAbi([
  "function convertFromCollateral(address user, uint256 amount, bytes data) returns (uint256)",
]);
// an ERC4626 vault, as the Safe uses one itself
const ERC4626_VAULT_ABI = parseAbi([
  "function asset() view returns (address)",
  "function decimals() view returns (uint8)",
  "function symbol() view returns (string)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
]);

/** What a call pulls from the Safe, which it approves. */
type Pull = { token: Address; spender: Address; amount: bigint };
/** What a conversion leaves in the Safe besides what it gives (its margins), at today's rates. */
type Leftover = { token: Address; symbol: string; decimals: number; amount: bigint };
/** Calls turning one token into another for the Safe, what they pull from it, what they give it at least, and what they leave in it. */
type Conversion = { calls: TxCall[]; pulls: Pull[]; out: bigint; left: Leftover[] };

/** One approval per token and spender, for all the calls pull. */
function approvalsFor(pulls: Pull[]): TxStep[] {
  const totals = new Map<string, Pull>();
  for (const pull of pulls) {
    const key = `${pull.token}:${pull.spender}`.toLowerCase();
    totals.set(key, { ...pull, amount: (totals.get(key)?.amount ?? 0n) + pull.amount });
  }
  return [...totals.values()].map((pull) => approval(pull.token, pull.spender, pull.amount));
}

const marketDeposit = (market: FirmMarket, account: Address, amount: bigint): Conversion => ({
  calls: [contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "deposit", args: [account, amount] })],
  pulls: [{ token: market.collateral as Address, spender: market.address as Address, amount }],
  out: amount,
  left: [],
});

/** How the token a Safe's rounds swap becomes the market's collateral and back, the Safe making the calls. */
type SwapConversion = {
  /** the collateral, or an underlying of it */
  token: Address;
  symbol: string;
  decimals: number;
  /** swapped tokens to collateral, deposited in the market for the Safe */
  deposit: (amount: bigint) => Conversion;
  /** withdrawn collateral to swapped tokens: nothing to do where they're the collateral */
  redeem: (amount: bigint) => Conversion;
  /** the tokens and spenders its deposits pull, and its redemptions: all of them approved in the simulations */
  depositSpenders: { token: Address; spender: Address }[];
  redeemSpenders: { token: Address; spender: Address }[];
  /** whether the form takes the swapped token as a deposit too (a vault helper's underlying) */
  takesTokenDeposit: boolean;
};

async function swapConversion(
  market: FirmMarket,
  aleData: AleData,
  account: Address,
  direction: "up" | "down",
  /** what's swapped: DOLA borrowed (up), collateral sold (down) */
  amount: bigint,
): Promise<SwapConversion> {
  const marketAddress = market.address as Address;
  const collateral = market.collateral as Address;
  const decimals = market.decimals ?? 18;
  if (aleData.buySellToken.toLowerCase() === collateral.toLowerCase()) {
    const vaults = market.isERC4626Collateral
      ? await vaultPath(collateral, market.name, decimals, direction, amount, account)
      : undefined;
    if (vaults) return vaultConversion(market, account, vaults);
    return {
      token: collateral,
      symbol: market.name,
      decimals,
      deposit: (amount) => marketDeposit(market, account, amount),
      redeem: (amount) => ({ calls: [], pulls: [], out: amount, left: [] }),
      depositSpenders: [{ token: collateral, spender: marketAddress }],
      redeemSpenders: [],
      takesTokenDeposit: false,
    };
  }
  // the vault's share price now, in underlying per whole share; both vaults' underlying
  // have the shares' decimals (yCRV, SwanUSD)
  const unit = 10n ** BigInt(decimals);
  const rate = market.isERC4626Collateral
    ? await readContract(wagmiConfig, { address: collateral, abi: ERC4626_ABI, functionName: "convertToAssets", args: [unit] })
    : await readContract(wagmiConfig, { address: collateral, abi: VAULT_ABI, functionName: "pricePerShare" });
  if (!rate) throw new SafeLeverageError("The vault's share price can't be read right now: try again.");
  const helper = aleData.helper;
  const underlying = aleData.buySellToken;
  // the market's address for an ERC4626 helper, nothing for st-yCRV's
  const data = encodeTransformer(market, 0n);
  return {
    token: underlying,
    symbol: market.underlyingSymbol ?? market.name,
    decimals,
    deposit: (amount) => ({
      calls: [
        market.isERC4626Collateral
          ? contractCall({
              address: helper,
              abi: ERC4626_VAULT_HELPER_ABI,
              functionName: "convertToCollateralAndDeposit",
              args: [amount, account, data],
            })
          : contractCall({ address: helper, abi: YEARN_VAULT_HELPER_ABI, functionName: "convertToCollateralAndDeposit", args: [amount, data] }),
      ],
      pulls: [{ token: underlying, spender: helper, amount }],
      // rounded down, and a bit under, for the vault's own rounding and its price moving
      out: lessBps((amount * unit) / rate, 1n),
      // the helper deposits all the shares it mints
      left: [],
    }),
    redeem: (amount) => {
      // what the shares redeem for at today's rate; the round swaps a bit under, the rest
      // staying in the Safe
      const assets = (amount * rate) / unit;
      const out = lessBps(assets, 2n);
      return {
        calls: [
          contractCall({ address: helper, abi: VAULT_HELPER_REDEEM_ABI, functionName: "convertFromCollateral", args: [account, amount, data] }),
        ],
        pulls: [{ token: collateral, spender: helper, amount }],
        out,
        left: [{ token: underlying, symbol: market.underlyingSymbol ?? market.name, decimals, amount: assets - out }],
      };
    },
    depositSpenders: [{ token: underlying, spender: helper }],
    redeemSpenders: [{ token: collateral, spender: helper }],
    takesTokenDeposit: true,
  };
}

// A vault the aggregators route only as a whole (through Enso, which can't route
// around a pool, so the rounds can't get past one they drain), whose underlying, or
// the underlying's underlying..., KyberSwap routes: the rounds swap that, and the Safe
// deposits it into the vaults itself, or withdraws it from them (ysyBOLD: BOLD, into
// yBOLD, then ysyBOLD). Vaults this deep at most:
const MAX_VAULT_DEPTH = 3;

/** A vault the Safe goes through: the underlying it takes, its share price now, and its shares' symbol and decimals. */
type VaultLevel = { vault: Address; asset: Address; unit: bigint; rate: bigint; symbol: string; decimals: number };

// Whether KyberSwap swaps `amount` of a token for DOLA (down) or DOLA for it (up): at a
// price the swap service's best quote doesn't beat by more than this, as KyberSwap
// sometimes routes a token only through a pool too thin to use (ysyBOLD to DOLA,
// 2026-11: 50k for under 100 DOLA). Asked once a session per token and size.
const KYBER_FAIR_BPS = 100n;
const kyberRoutable = new Map<string, Promise<boolean>>();
function kyberRoutes(token: Address, direction: "up" | "down", amount: bigint, account: Address): Promise<boolean> {
  const key = `${direction}:${token.toLowerCase()}:${amount.toString().length}`;
  const known = kyberRoutable.get(key);
  if (known) return known;
  const [buy, sell] = direction === "up" ? [token, DOLA] : [DOLA, token];
  const quote = (aggregator?: string) =>
    paced(() => getAleSellQuote(buy, sell, amount.toString(), "0.1", true, { recipient: account, aggregator }), 1);
  const asked = Promise.all([quote("kyberswap"), quote()]).then(
    ([kyber, best]) => {
      const kyberOut = kyber.bestProxyName === "kyberswap" ? BigInt(kyber.buyAmount || "0") : 0n;
      return kyberOut > 0n && kyberOut * BPS >= BigInt(best.buyAmount || "0") * (BPS - KYBER_FAIR_BPS);
    },
    // the swap service didn't answer: not for now, asked again next time
    () => {
      kyberRoutable.delete(key);
      return false;
    },
  );
  kyberRoutable.set(key, asked);
  return asked;
}

/** The vault's underlying and share price, with the underlying's decimals and symbol; nothing for a token that isn't one. */
async function readVaultLevel(vault: Address, unit: bigint) {
  try {
    const [asset, rate] = await Promise.all([
      readContract(wagmiConfig, { address: vault, abi: ERC4626_VAULT_ABI, functionName: "asset" }),
      readContract(wagmiConfig, { address: vault, abi: ERC4626_VAULT_ABI, functionName: "convertToAssets", args: [unit] }),
    ]);
    const [decimals, symbol] = await Promise.all([
      readContract(wagmiConfig, { address: asset, abi: ERC4626_VAULT_ABI, functionName: "decimals" }),
      readContract(wagmiConfig, { address: asset, abi: ERC4626_VAULT_ABI, functionName: "symbol" }),
    ]);
    return rate > 0n ? { level: { vault, asset, unit, rate }, decimals: Number(decimals), symbol } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The vaults between a collateral KyberSwap doesn't route (fairly) and the first
 * underlying it does, if any, for an `amount` of DOLA (up) or collateral (down).
 */
async function vaultPath(
  collateral: Address,
  symbol: string,
  decimals: number,
  direction: "up" | "down",
  amount: bigint,
  account: Address,
): Promise<{ levels: VaultLevel[]; token: Address; symbol: string; decimals: number } | undefined> {
  if (await kyberRoutes(collateral, direction, amount, account)) return undefined;
  const levels: VaultLevel[] = [];
  let vault = collateral;
  let vaultSymbol = symbol;
  let vaultDecimals = decimals;
  // down, what's sold at each level: the collateral, then what it's worth in each underlying
  let sold = amount;
  for (let depth = 0; depth < MAX_VAULT_DEPTH; depth++) {
    const read = await readVaultLevel(vault, 10n ** BigInt(vaultDecimals));
    if (!read) return undefined;
    levels.push({ ...read.level, symbol: vaultSymbol, decimals: vaultDecimals });
    sold = (sold * read.level.rate) / read.level.unit;
    if (await kyberRoutes(read.level.asset, direction, direction === "up" ? amount : sold, account)) {
      return { levels, token: read.level.asset, symbol: read.symbol, decimals: read.decimals };
    }
    vault = read.level.asset;
    vaultSymbol = read.symbol;
    vaultDecimals = read.decimals;
  }
  return undefined;
}

function vaultConversion(
  market: FirmMarket,
  account: Address,
  path: { levels: VaultLevel[]; token: Address; symbol: string; decimals: number },
): SwapConversion {
  const { levels } = path;
  return {
    token: path.token,
    symbol: path.symbol,
    decimals: path.decimals,
    // into each vault from the deepest, what it mints rounded down and a bit under (for
    // its price moving until the batch is executed) going into the next, then the market
    deposit: (amount) => {
      const calls: TxCall[] = [];
      const pulls: Pull[] = [];
      const left: Leftover[] = [];
      let assets = amount;
      for (const { vault, asset, unit, rate, symbol, decimals } of [...levels].reverse()) {
        calls.push(contractCall({ address: vault, abi: ERC4626_VAULT_ABI, functionName: "deposit", args: [assets, account] }));
        pulls.push({ token: asset, spender: vault, amount: assets });
        const minted = (assets * unit) / rate;
        assets = lessBps(minted, 1n);
        // the shares it mints over what goes on
        left.push({ token: vault, symbol, decimals, amount: minted - assets });
      }
      const deposited = marketDeposit(market, account, assets);
      return { calls: [...calls, ...deposited.calls], pulls: [...pulls, ...deposited.pulls], out: assets, left };
    },
    // out of each vault from the collateral's, what its shares are worth rounded down and
    // a bit under, withdrawn exactly: unlike a redemption, a withdrawal reverts rather
    // than take a loss the vault would report then
    redeem: (amount) => {
      const calls: TxCall[] = [];
      const left: Leftover[] = [];
      let shares = amount;
      for (const { vault, unit, rate, symbol, decimals } of levels) {
        const assets = lessBps((shares * rate) / unit, 2n);
        calls.push(contractCall({ address: vault, abi: ERC4626_VAULT_ABI, functionName: "withdraw", args: [assets, account, account] }));
        // the shares the withdrawal doesn't take
        left.push({ token: vault, symbol, decimals, amount: shares - (assets * unit) / rate });
        shares = assets;
      }
      // its own shares: nothing to approve
      return { calls, pulls: [], out: shares, left };
    },
    depositSpenders: [
      ...levels.map(({ vault, asset }) => ({ token: asset, spender: vault })),
      { token: market.collateral as Address, spender: market.address as Address },
    ],
    redeemSpenders: [],
    takesTokenDeposit: false,
  };
}

/**
 * The rounds that borrow `borrow` DOLA into collateral for the connected Safe on an
 * aggregator market: each borrows what the collateral so far allows (with the
 * margin), swaps it and deposits the swap's minimum (converted by the vault's helper,
 * where the ALE swaps the underlying, or by the vaults, see vaultPath), until it's
 * all borrowed.
 */
async function planSwapLeverageUp(p: SafeLeverageUpParams, account: Address): Promise<SafeLeveragePlan> {
  const { market } = p;
  if (p.depositIsDola) throw new SafeLeverageError("On this market, a Safe's leverage starts from a collateral deposit.");
  if (p.borrow <= 0n) throw new SafeLeverageError("Nothing to borrow.");
  const [s, conversion] = await Promise.all([readMarketState(market, account), swapConversion(market, p.aleData, account, "up", p.borrow)]);
  if (p.depositIsUnderlying && !conversion.takesTokenDeposit) {
    throw new SafeLeverageError("This market's leverage starts from a collateral deposit.");
  }
  const margin = swapRoundMarginBps(market);
  const slippage = slippageBps(p.slippagePerc);
  const minDebt = BigInt(Math.round(p.minDebt)) * WAD;
  const deadline = (await chainTime()) + SAFE_SWAP_VALIDITY_S;
  const dbr = p.dbrDays
    ? await approxDbrAndDolaNeeded(p.borrow, p.dbrDays, DEFAULT_DBR_BUY_SLIPPAGE).then((approx) => ({
        dolaIn: approx.dolaForDbrWithSlippage,
        minDbr: approx.minDbr,
      }))
    : undefined;

  const marketAddress = market.address as Address;
  const borrowCall = (amount: bigint) =>
    contractCall({ address: marketAddress, abi: F2_MARKET_ABI, functionName: "borrow", args: [amount] });
  // the batch's calls, as the rounds are sized (each round's swap is checked after
  // them), and what they pull from the Safe
  const done: TxCall[] = [];
  const pulls: Pull[] = [];
  // what the conversions leave in the Safe
  const left: Leftover[] = [];
  // an underlying deposit counts for the shares it mints
  const initial =
    p.initialDeposit > 0n
      ? p.depositIsUnderlying
        ? conversion.deposit(p.initialDeposit)
        : marketDeposit(market, account, p.initialDeposit)
      : undefined;
  if (initial) {
    done.push(...initial.calls);
    pulls.push(...initial.pulls);
    left.push(...initial.left);
  }
  // all of it, in the simulations: DOLA for every router so far too, the rounds before
  // a switch to KyberSwap having gone through another
  const checkApprovals = (router: Address) => [
    approveAll(market.collateral as Address, marketAddress),
    ...conversion.depositSpenders.map(({ token, spender }) => approveAll(token, spender)),
    ...[...new Set([...rounds.map((round) => round.spender), router])].map((spender) => approveAll(DOLA, spender)),
  ];

  let deposits = s.deposits + (initial?.out ?? 0n);
  let debt = s.debt;
  let remaining = p.borrow;
  let swapped = 0n;
  let quoted = 0n;
  let aggregator: string | undefined;
  // where the rounds swap, and the pools they've drained
  const venues = newSwapVenues();
  const rounds: SwapRound[] = [];
  // what each round deposits at least, in collateral
  const depositedOut: bigint[] = [];
  while (remaining > 0n) {
    if (rounds.length >= SAFE_MAX_SWAP_ROUNDS) {
      throw new SafeLeverageError(
        `This leverage takes more than ${SAFE_MAX_SWAP_ROUNDS} borrow-and-swap rounds, too many for one Safe transaction: lower the leverage.`,
      );
    }
    const room = borrowRoom(s, deposits, debt, margin);
    if (room <= 0n) throw new SafeLeverageError("Not enough free borrowing power to leverage from a Safe.");
    const amount = min(remaining, room);
    // the borrow controller denies a borrow leaving the debt under the market's minimum
    if (debt + amount < minDebt) {
      throw new SafeLeverageError(
        `A Safe leverages in rounds, and the first one would borrow less than the ${p.minDebt.toLocaleString()} DOLA minimum debt: deposit more collateral.`,
      );
    }
    const borrow = borrowCall(amount);
    const round = await quoteSwapRound({
      sellToken: DOLA,
      buyToken: conversion.token,
      amount,
      swappedBefore: swapped,
      quotedBefore: quoted,
      slippageBps: slippage,
      account,
      deadline,
      aggregator,
      venues,
      check: swapCheck(account, conversion.token, checkApprovals, () => [...done, borrow]),
    });
    const deposited = conversion.deposit(round.minOut);
    rounds.push(round);
    depositedOut.push(deposited.out);
    done.push(borrow, round.call, ...deposited.calls);
    pulls.push(...deposited.pulls);
    left.push(...deposited.left);
    aggregator = round.aggregator;
    debt += amount;
    remaining -= amount;
    swapped += amount;
    quoted = round.quotedUpTo;
    deposits += deposited.out;
  }
  if (dbr && borrowRoom(s, deposits, debt, margin) < dbr.dolaIn) {
    throw new SafeLeverageError("Not enough borrowing power left for the DBR purchase: lower the leverage.");
  }

  // what the deposits pull: the swaps' minimums, and the initial deposit, each through
  // the calls converting it (the vault's helper, the vaults) or the market
  const steps: TxStep[] = [...approvalsFor(pulls), ...routerApprovals(DOLA, rounds), ...done];
  if (dbr) steps.push(borrowCall(dbr.dolaIn), ...(await buyDbrSteps(dbr.dolaIn, dbr.minDbr, account, deadline)));
  return {
    rounds: rounds.length,
    steps,
    minOut: depositedOut.reduce((sum, out) => sum + out, 0n),
    repaid: 0n,
    swap: swapInfo(
      rounds,
      rounds.map((round) => round.minOut),
      deadline,
      { decimals: conversion.decimals, symbol: conversion.symbol, depositable: conversion.token === market.collateral || conversion.takesTokenDeposit },
      {
        dola: swapped,
        collateral: rounds.reduce((sum, round) => sum + conversion.deposit(round.expectedOut).out, 0n),
        collateralDecimals: market.decimals ?? 18,
      },
      left,
    ),
  };
}

/**
 * The rounds that sell `sell` collateral for the connected Safe's debt on an
 * aggregator market: each withdraws what the debt left allows (with the margin),
 * swaps it (redeemed for the underlying first, where the ALE swaps that, or withdrawn
 * from the vaults, see vaultPath) and repays the swap's minimum. DOLA past the debt
 * stays in the Safe, as the ALE would send it there.
 */
async function planSwapLeverageDown(p: SafeLeverageDownParams, account: Address): Promise<SafeLeveragePlan> {
  const [s, conversion] = await Promise.all([
    readMarketState(p.market, account),
    swapConversion(p.market, p.aleData, account, "down", p.sell),
  ]);
  const plan = await planSwapDownRounds(p, account, s, conversion);
  // a sale meant to clear the debt is sized on the leverage engine's quotes; the Safe's
  // swaps, through routes that still hold when it's executed, can give less: sized up
  // once on what they repay, and a little more
  const shortBy = s.debt > plan.repaid ? s.debt - plan.repaid : 0n;
  const fromSwaps = plan.repaid - p.extraDola;
  if (!p.repayAll || shortBy === 0n || fromSwaps <= 0n || p.sell >= s.deposits) return plan;
  const sell = min(s.deposits, (p.sell * (fromSwaps + shortBy) * (BPS + 20n)) / (fromSwaps * BPS));
  return planSwapDownRounds({ ...p, sell }, account, s, conversion);
}

async function planSwapDownRounds(
  p: SafeLeverageDownParams,
  account: Address,
  s: MarketState,
  conversion: SwapConversion,
): Promise<SafeLeveragePlan> {
  const { market } = p;
  const margin = swapRoundMarginBps(market);
  const slippage = slippageBps(p.slippagePerc);
  if (p.sell <= 0n) throw new SafeLeverageError("Nothing to sell.");
  if (p.sell > s.deposits) throw new SafeLeverageError("That's more than your deposited collateral.");
  if (p.extraDola > s.debt) throw new SafeLeverageError("The extra DOLA repaid exceeds your debt.");
  const deadline = (await chainTime()) + SAFE_SWAP_VALIDITY_S;

  const marketAddress = market.address as Address;
  const repayCall = (amount: bigint) =>
    contractCall({ address: marketAddress, abi: F2_MARKET_ABI, functionName: "repay", args: [account, amount] });
  // the batch's calls, as the rounds are sized (each round's swap is checked after
  // them), and what they pull from the Safe
  const done: TxCall[] = p.extraDola > 0n ? [repayCall(p.extraDola)] : [];
  const pulls: Pull[] = [];
  // what the conversions leave in the Safe
  const left: Leftover[] = [];
  // all of it, in the simulations: the token for every router so far too, the rounds
  // before a switch to KyberSwap having gone through another
  const checkApprovals = (router: Address) => [
    ...conversion.redeemSpenders.map(({ token, spender }) => approveAll(token, spender)),
    ...[...new Set([...rounds.map((round) => round.spender), router])].map((spender) => approveAll(conversion.token, spender)),
    approveAll(DOLA, marketAddress),
  ];

  let deposits = s.deposits;
  let debt = s.debt - p.extraDola;
  let remaining = p.sell;
  let swapped = 0n;
  let quoted = 0n;
  let aggregator: string | undefined;
  // where the rounds swap, and the pools they've drained
  const venues = newSwapVenues();
  const rounds: SwapRound[] = [];
  const repays: bigint[] = [];
  while (remaining > 0n) {
    if (rounds.length >= SAFE_MAX_SWAP_ROUNDS) {
      throw new SafeLeverageError(
        `This takes more than ${SAFE_MAX_SWAP_ROUNDS} withdraw-and-swap rounds, too many for one Safe transaction: deleverage in smaller steps, or repay some debt from the wallet first.`,
      );
    }
    const room = withdrawRoom(s, deposits, debt, margin);
    if (room <= 0n) {
      throw new SafeLeverageError("Your debt leaves no collateral to withdraw: repay some debt from the wallet first.");
    }
    const amount = min(remaining, room);
    // withdrawn, and converted to what's swapped where that's an underlying
    const redeemed = conversion.redeem(amount);
    const out = [
      contractCall({ address: marketAddress, abi: F2_MARKET_ABI, functionName: "withdraw", args: [amount] }),
      ...redeemed.calls,
    ];
    // what the round sells: the collateral withdrawn, or the underlying it gives at least
    const round = await quoteSwapRound({
      sellToken: conversion.token,
      buyToken: DOLA,
      amount: redeemed.out,
      swappedBefore: swapped,
      quotedBefore: quoted,
      slippageBps: slippage,
      account,
      deadline,
      aggregator,
      venues,
      check: swapCheck(account, DOLA, checkApprovals, () => [...done, ...out]),
    });
    const repay = min(round.minOut, debt);
    rounds.push(round);
    repays.push(repay);
    done.push(...out, round.call, ...(repay > 0n ? [repayCall(repay)] : []));
    pulls.push(...redeemed.pulls);
    left.push(...redeemed.left);
    aggregator = round.aggregator;
    deposits -= amount;
    remaining -= amount;
    swapped += round.amountIn;
    quoted = round.quotedUpTo;
    debt -= repay;
  }

  const repaid = p.extraDola + repays.reduce((sum, repay) => sum + repay, 0n);
  const steps: TxStep[] = [
    ...approvalsFor(pulls),
    ...routerApprovals(conversion.token, rounds),
    approval(DOLA, marketAddress, repaid),
    ...done,
  ];
  return {
    rounds: rounds.length,
    steps,
    minOut: rounds.reduce((sum, round) => sum + round.minOut, 0n),
    repaid,
    swap: swapInfo(
      rounds,
      repays,
      deadline,
      { decimals: 18, symbol: "DOLA", depositable: false },
      {
        dola: rounds.reduce((sum, round) => sum + round.expectedOut, 0n),
        collateral: p.sell,
        collateralDecimals: market.decimals ?? 18,
      },
      left,
    ),
  };
}

// ---------------------------------------------------------------------------
// Simulation
// ---------------------------------------------------------------------------

// Safe's MultiSendCallOnly v1.4.1, whose code runs the batch as the Safe in the
// simulation, all or nothing as the Safe will; a failing call reverts it without a
// reason, which Multicall3's code then finds: it runs the calls one by one, as the
// Safe too, and returns each one's result
const MULTISEND_CALL_ONLY = "0x9641d764fc13c8B624c04430C7356C1C7C8102e2" as Address;
const MULTISEND_ABI = parseAbi(["function multiSend(bytes transactions) payable"]);
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as Address;
const MULTICALL3_ABI = parseAbi([
  "struct Call3 { address target; bool allowFailure; bytes callData; }",
  "struct Result { bool success; bytes returnData; }",
  "function aggregate3(Call3[] calls) payable returns (Result[] returnData)",
]);
// an address with nothing, as the simulated sender
const SIMULATION_SENDER = "0x000000000000000000000000000000000000dEaD" as Address;

// The simulations put other code at the Safe's address, which not every RPC takes:
// the configured ones (the main RPC, then its fallback), then a public one that
// does. Without them a batch of swaps, its minimums and recipients unchecked, isn't
// proposed.
const simulationClient = createPublicClient({
  chain: mainnet,
  transport: fallback([...rpcTransports, http("https://ethereum-rpc.publicnode.com")]),
});
const UNSIMULATED =
  "The Safe's swaps can't be simulated right now, and they're only proposed once checked: try again in a moment.";
// Dev only: NEXT_PUBLIC_SKIP_SAFE_SIMULATION=true proposes Safe batches unsimulated, for
// a wallet whose RPC is a fork (e.g. a Tenderly Virtual TestNet). The app reads through
// it, but these simulations run on mainnet, which doesn't have the fork's balances or
// whitelisting. Each swap's minimum then comes from the quotes alone.
const SKIP_SAFE_SIMULATION =
  process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_SKIP_SAFE_SIMULATION === "true";
if (SKIP_SAFE_SIMULATION && typeof window !== "undefined") {
  console.warn("Safe batches are proposed unsimulated (NEXT_PUBLIC_SKIP_SAFE_SIMULATION).");
}

/** The chain's time, unix seconds: KyberSwap's deadline goes by it, not by this computer's clock. */
export async function chainTime(): Promise<number> {
  const block = await simulationClient.getBlock().catch(() => undefined);
  if (!block) throw new SafeLeverageError(UNSIMULATED);
  return Number(block.timestamp);
}

const codeCache = new Map<Address, Promise<Hex | undefined>>();
function codeOf(address: Address) {
  const cached = codeCache.get(address);
  if (cached) return cached;
  const code = simulationClient.getCode({ address });
  // read again next time if the RPC failed
  code.catch(() => codeCache.delete(address));
  codeCache.set(address, code);
  return code;
}

/** The batch's calls, every approval in it (the simulation doesn't read allowances). */
function stepsToCalls(steps: TxStep[]): TxCall[] {
  // as sendTxCalls sends them: one approval per token and spender, at the first one,
  // for all they pull (another approve would replace the allowance, not add to it)
  const keyOf = (token: Address, spender: Address) => `${token}:${spender}`.toLowerCase();
  const totals = new Map<string, bigint>();
  for (const step of steps) {
    if (!("approve" in step)) continue;
    const key = keyOf(step.approve.token, step.approve.spender);
    totals.set(key, (totals.get(key) ?? 0n) + step.approve.amount);
  }
  return steps.flatMap((step) => {
    if ("approve" in step) {
      const { token, spender } = step.approve;
      const key = keyOf(token, spender);
      const amount = totals.get(key);
      if (amount === undefined) return [];
      totals.delete(key);
      return amount > 0n
        ? [{ to: token, data: encodeFunctionData({ abi: ERC20_ABI, functionName: "approve", args: [spender, amount] }) }]
        : [];
    }
    if ("deferred" in step) throw new Error("A Safe batch can't defer a call");
    return [step];
  });
}

const encodeMultiSend = (calls: TxCall[]) =>
  encodeFunctionData({
    abi: MULTISEND_ABI,
    functionName: "multiSend",
    args: [
      concat(
        calls.map((call) =>
          encodePacked(
            ["uint8", "address", "uint256", "uint256", "bytes"],
            [0, call.to, call.value ?? 0n, BigInt(size(call.data)), call.data],
          ),
        ),
      ),
    ],
  });

// a failing call's own revert data, e.g. "Exceeded credit limit"
const revertReason = (data: Hex) => {
  try {
    const { errorName, args } = decodeErrorResult({ abi: [], data });
    return errorName === "Error" ? String(args?.[0]) : `${errorName}${args?.length ? ` ${args.join(", ")}` : ""}`;
  } catch {
    return "it reverts";
  }
};

/** Which of the calls fails first when the Safe makes them, and why: Multicall3's code in the Safe's place. */
async function findFailingCall(safe: Address, calls: TxCall[]) {
  const client = simulationClient;
  const code = await codeOf(MULTICALL3);
  if (!code) return undefined;
  const { data } = await client.call({
    account: SIMULATION_SENDER,
    to: safe,
    data: encodeFunctionData({
      abi: MULTICALL3_ABI,
      functionName: "aggregate3",
      args: [calls.map((call) => ({ target: call.to, allowFailure: true, callData: call.data }))],
    }),
    stateOverride: [{ address: safe, code }],
  });
  if (!data) return undefined;
  const results = decodeFunctionResult({ abi: MULTICALL3_ABI, functionName: "aggregate3", data });
  const index = results.findIndex((result) => !result.success);
  return index === -1 ? undefined : { index, reason: revertReason(results[index].returnData) };
}

/**
 * Runs the batch as the Safe would, on the latest block: the Safe's code swapped
 * for MultiSendCallOnly's, which makes the calls from the Safe's address. Throws a
 * SafeLeverageError naming the first call that fails. Returns the gas it takes, or
 * undefined when no RPC can simulate (no state overrides): a batch without swaps is
 * then sent unchecked, one with swaps isn't sent (see checkedSafePlan).
 */
export async function simulateSafeBatch(safe: Address, steps: TxStep[]): Promise<bigint | undefined> {
  const client = simulationClient;
  const code = await codeOf(MULTISEND_CALL_ONLY).catch(() => undefined);
  if (!code) return undefined;
  const calls = stepsToCalls(steps);

  let gas: bigint;
  try {
    gas = await client.estimateGas({
      account: SIMULATION_SENDER,
      to: safe,
      data: encodeMultiSend(calls),
      stateOverride: [{ address: safe, code }],
    });
  } catch (error) {
    // an RPC that can't override state: nothing to tell
    if (!(error instanceof BaseError) || !error.walk((e) => e instanceof ExecutionRevertedError)) return undefined;
    const failing = await findFailingCall(safe, calls).catch(() => undefined);
    throw new SafeLeverageError(
      failing
        ? `The batch would fail at its call ${failing.index + 1} of ${calls.length} (${callName(calls[failing.index])}): ${failing.reason}.`
        : "The batch would fail as it is now: try again in a moment, or change the amount.",
    );
  }
  if (gas > MAX_BATCH_GAS) {
    throw new SafeLeverageError("This batch is too large for one transaction: lower the amount.");
  }
  return gas;
}

// the batch's calls carry their function's name, but its approvals and swaps
const callName = (call: TxCall) =>
  call.write?.functionName ?? (call.data.startsWith("0x095ea7b3") ? "approve" : "swap");

// Multicall3's clock: whether the RPC runs a call at the block time it's given
const BLOCK_TIME_ABI = parseAbi(["function getCurrentBlockTimestamp() view returns (uint256)"]);
let futureCalls: Promise<boolean> | undefined;
function rpcCallsAhead(): Promise<boolean> {
  futureCalls ??= (async () => {
    const time = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const { data } = await simulationClient.call({
      to: MULTICALL3,
      data: encodeFunctionData({ abi: BLOCK_TIME_ABI, functionName: "getCurrentBlockTimestamp" }),
      blockOverrides: { time },
    });
    return !!data && decodeFunctionResult({ abi: BLOCK_TIME_ABI, functionName: "getCurrentBlockTimestamp", data }) === time;
  })().catch(() => {
    // asked again next time: the RPC failing isn't an answer
    futureCalls = undefined;
    return false;
  });
  return futureCalls;
}

/**
 * Until when a swapping batch still goes through, in unix seconds: run as the Safe
 * at its swap data's deadline and, failing there, at earlier times (Enso's swap
 * data can expire within minutes). Prices are today's in every run, so what this
 * finds is swap data expiring. Undefined when the RPC can't run calls ahead in time.
 */
async function swapBatchValidUntil(safe: Address, steps: TxStep[], deadline: number): Promise<number | undefined> {
  if (!(await rpcCallsAhead())) return undefined;
  const code = await codeOf(MULTISEND_CALL_ONLY).catch(() => undefined);
  if (!code) return undefined;
  const client = simulationClient;
  const data = encodeMultiSend(stepsToCalls(steps));
  const now = await chainTime();
  const last = deadline - 10;
  const times = [last, now + 480, now + 360, now + 240, now + 120, now + 60].filter(
    (time, i, all) => time > now && time <= last && all.indexOf(time) === i,
  );
  for (const time of times) {
    try {
      await client.call({
        account: SIMULATION_SENDER,
        to: safe,
        data,
        stateOverride: [{ address: safe, code }],
        blockOverrides: { time: BigInt(time) },
      });
      return time;
    } catch (error) {
      // the RPC failing: it can't tell
      if (!(error instanceof BaseError) || !error.walk((e) => e instanceof ExecutionRevertedError)) return undefined;
    }
  }
  throw new SafeLeverageError("The swap quotes expire within a minute, too soon for a Safe to execute them: try again.");
}

/**
 * Until when a plan's batch is to be executed, in unix seconds: as simulated, else
 * KyberSwap's deadline, or 2 minutes for Enso, whose routes can expire sooner, to be
 * safe. KyberSwap's batches revert past it; Enso's can still go through, at the
 * minimums set from their quotes.
 */
export const safeSwapExpiry = (swap: SafeSwapInfo) =>
  swap.validUntil ?? (swap.aggregators.includes("kyberswap") ? swap.deadline : swap.quotedAt + 120);

/** A plan, simulated: what the form shows before it's proposed. Its swaps, if any, simulated ahead in time too. */
export async function checkedSafePlan(plan: SafeLeveragePlan, account = requireAccount()): Promise<SafeLeveragePlan> {
  if (SKIP_SAFE_SIMULATION) return plan;
  const gas = await simulateSafeBatch(account, plan.steps);
  if (!plan.swap && !plan.dbrDeadline) return { ...plan, gas };
  // swaps' minimums and recipients are only known good simulated
  if (gas === undefined) throw new SafeLeverageError(UNSIMULATED);
  if (!plan.swap) {
    const validUntil = await swapBatchValidUntil(account, plan.steps, plan.dbrDeadline!);
    return { ...plan, gas, dbrDeadline: validUntil ?? plan.dbrDeadline };
  }
  return { ...plan, gas, swap: { ...plan.swap, validUntil: await swapBatchValidUntil(account, plan.steps, plan.swap.deadline) } };
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

/**
 * Why a Safe can't leverage through this connection: it doesn't batch (EIP-5792).
 * Rabby's Safe accounts don't: Rabby makes each request its own Safe transaction,
 * one call (no wallet_sendCalls; it drops a request's delegatecall `operation`).
 */
export function safeBatchUnsupported(connector?: { id: string; name: string }): string {
  const ways = "open FiRM as a Safe App in Safe{Wallet}, or connect the Safe with the wallet list's Safe (WalletConnect).";
  return /rabby/i.test(`${connector?.id} ${connector?.name}`)
    ? `A Safe leverages in one batched transaction, and Rabby sends a Safe's transactions one call at a time: ${ways}`
    : `A Safe leverages in one batched transaction, and this connection can't batch: ${ways}`;
}

// the plan, simulated, proposed as one batch; one with swaps, followed with its expiry.
// Sized again as it's sent, it can't fall short of the minimum shown past the
// slippage: the form then shows the new figures, for the user to check first
async function proposePlan(
  plan: SafeLeveragePlan,
  account: Address,
  shown: { minOut?: bigint; slippagePerc: string },
): Promise<Hash> {
  if (shown.minOut !== undefined && plan.minOut < lessBps(shown.minOut, slippageBps(shown.slippagePerc))) {
    const queries = getQueryClient();
    void queries.invalidateQueries({ queryKey: ["firm", "safe-leverage-up"] });
    void queries.invalidateQueries({ queryKey: ["firm", "safe-leverage-down"] });
    throw new SafeLeverageError("Prices moved since the figures shown: check the new ones, then try again.");
  }
  const checked = await checkedSafePlan(plan, account);
  const expiry = checked.swap ? safeSwapExpiry(checked.swap) : checked.dbrDeadline;
  const expiresAt = expiry ? expiry * 1000 : undefined;
  return sendTxCalls(checked.steps, { batchOnly: safeBatchUnsupported(getAccount(wagmiConfig).connector), expiresAt });
}

/** Leverage up from a Safe: sized again on the chain as it's sent, simulated, then proposed as one batch. */
export async function txSafeLeverageUp(params: SafeLeverageUpParams): Promise<Hash> {
  const account = requireAccount();
  return proposePlan(await planSafeLeverageUp(params, account), account, {
    minOut: params.shownMinOut,
    slippagePerc: params.slippagePerc,
  });
}

/** Deleverage from a Safe, the same way. */
export async function txSafeLeverageDown(params: SafeLeverageDownParams): Promise<Hash> {
  const account = requireAccount();
  return proposePlan(await planSafeLeverageDown(params, account), account, {
    minOut: params.shownMinOut,
    slippagePerc: params.slippagePerc,
  });
}
