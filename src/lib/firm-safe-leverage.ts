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
// Only for the markets whose ALE converts DOLA through a helper, without an
// aggregator swap (isAleWithoutSwap): an aggregator's quote is for one amount,
// sent from the ALE, and can't be split into rounds.
//
// Amounts are fixed when the batch is built. Every round keeps a margin under the
// credit limit for prices moving until the Safe's owners execute it, and the batch
// is simulated before it's proposed: one that would revert isn't sent.
import { getAccount, getPublicClient, readContract } from "@wagmi/core";
import {
  BaseError,
  concat,
  encodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeFunctionData,
  encodePacked,
  ExecutionRevertedError,
  parseAbi,
  size,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ERC20_ABI, F2_ESCROW_ABI, F2_MARKET_ABI, F2_ORACLE_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { nonProxySwapEstimate, SDOLA_ADDRESS } from "@/lib/curve-lp";
import { approxDbrAndDolaNeeded, buyDbrSteps, DEFAULT_DBR_BUY_SLIPPAGE } from "@/lib/firm-tx";
import { approval, contractCall, sendTxCalls, type TxCall, type TxStep } from "@/lib/tx-send";
import type { AleData } from "@/lib/firm-ale";
import type { FirmMarket } from "@/types/firm";

const DOLA = ADDRESSES.DOLA as Address;
const WAD = 10n ** 18n;
const BPS = 10_000n;

/** Most borrow-and-deposit (or withdraw-and-repay) rounds in one Safe transaction (a round takes up to ~700k gas). */
export const SAFE_MAX_ROUNDS = 20;
/** Each round leaves this much of the credit limit unused (0.25%): prices can move before the owners execute it. */
export const SAFE_ROUND_MARGIN_BPS = 25n;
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
};

/** Whether a Safe can leverage this market as a batch (see the top of this file). */
export const supportsSafeLeverage = (market: FirmMarket, aleData?: AleData) =>
  !!market.isAleWithoutSwap && market.aleTransformerType === "marketAddressAndAmount" && !!aleData?.isTransformToDola;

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
const borrowRoom = (s: MarketState, deposits: bigint, debt: bigint) =>
  lessBps(creditLimit(s, deposits), SAFE_ROUND_MARGIN_BPS) - debt;
const withdrawRoom = (s: MarketState, deposits: bigint, debt: bigint) => {
  if (debt === 0n) return deposits;
  const floor = (minimumCollateral(s, debt) * (BPS + SAFE_ROUND_MARGIN_BPS)) / BPS;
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
  /** collateral deposited first, or DOLA converted first when depositIsDola */
  initialDeposit: bigint;
  depositIsDola: boolean;
  /** DOLA borrowed for the boost, in all */
  borrow: bigint;
  /** DBR auto-buy for that many days: its cost borrowed on top, after the last deposit, and swapped for DBR */
  dbrDays?: number;
  slippagePerc: string;
  minDebt: number;
};

/**
 * The most a Safe can borrow for a boost in SAFE_MAX_ROUNDS rounds, for the
 * slider's range: the planner's rounds on the oracle price and the slippage (a
 * hair under, the pool's rates being a little off), where the planner then sizes
 * them on the pool's.
 */
export function safeMaxBoostBorrow(market: FirmMarket, deposits: number, debt: number, slippagePerc: string): number {
  const { price, collateralFactor } = market;
  if (!price || !collateralFactor) return 0;
  const keep = 1 - Number(SAFE_ROUND_MARGIN_BPS) / 10_000;
  const collateralPerDola = ((1 - (parseFloat(slippagePerc) || 0) / 100) * 0.995) / price;
  let col = deposits;
  let owed = debt;
  let borrowed = 0;
  for (let round = 0; round < SAFE_MAX_ROUNDS; round++) {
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
  if (!supportsSafeLeverage(market, aleData)) throw new SafeLeverageError("Leverage from a Safe isn't supported on this market.");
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
    if (dbr) {
      steps.push(
        contractCall({ address: market.address as Address, abi: F2_MARKET_ABI, functionName: "borrow", args: [dbr.dolaIn] }),
        ...(await buyDbrSteps(dbr.dolaIn, dbr.minDbr, account)),
      );
    }
    const minOut = sharesOf(s, depositMinLp) + roundMinLps.reduce((sum, lp) => sum + sharesOf(s, lp), 0n);
    return { rounds: rounds.length, steps, minOut, repaid: 0n };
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
};

/**
 * The rounds that sell `sell` collateral for the connected Safe's debt: each
 * withdraws what the debt left allows (with the margin), the helper converts it to
 * DOLA, and that repays the debt, which frees more collateral for the next. DOLA
 * past the debt stays in the Safe, as the ALE would send it there.
 */
export async function planSafeLeverageDown(p: SafeLeverageDownParams, account = requireAccount()): Promise<SafeLeveragePlan> {
  const { market, aleData } = p;
  if (!supportsSafeLeverage(market, aleData)) throw new SafeLeverageError("Deleverage from a Safe isn't supported on this market.");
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

const codeCache = new Map<Address, Promise<Hex | undefined>>();
function codeOf(address: Address) {
  const cached = codeCache.get(address);
  if (cached) return cached;
  const code = getPublicClient(wagmiConfig).getCode({ address });
  // read again next time if the RPC failed
  code.catch(() => codeCache.delete(address));
  codeCache.set(address, code);
  return code;
}

/** The batch's calls, every approval in it (the simulation doesn't read allowances). */
function stepsToCalls(steps: TxStep[]): TxCall[] {
  return steps.flatMap((step) => {
    if ("approve" in step) {
      const { token, spender, amount } = step.approve;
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
  const client = getPublicClient(wagmiConfig);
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
 * undefined when the RPC can't simulate (no state overrides): it's sent unchecked.
 */
export async function simulateSafeBatch(safe: Address, steps: TxStep[]): Promise<bigint | undefined> {
  const client = getPublicClient(wagmiConfig);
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
        ? `The batch would fail at its call ${failing.index + 1} of ${calls.length} (${calls[failing.index].write?.functionName ?? "approve"}): ${failing.reason}.`
        : "The batch would fail as it is now: try again in a moment, or change the amount.",
    );
  }
  if (gas > MAX_BATCH_GAS) {
    throw new SafeLeverageError("This batch is too large for one transaction: lower the amount.");
  }
  return gas;
}

/** A plan, simulated: what the form shows before it's proposed. */
export async function checkedSafePlan(plan: SafeLeveragePlan, account = requireAccount()): Promise<SafeLeveragePlan> {
  return { ...plan, gas: await simulateSafeBatch(account, plan.steps) };
}

// ---------------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------------

const NEEDS_BATCH =
  "A Safe leverages in one batched transaction, and this connection can't batch: connect the Safe with the wallet list's Safe (WalletConnect), or open FiRM as a Safe App.";

/** Leverage up from a Safe: sized again on the chain as it's sent, simulated, then proposed as one batch. */
export async function txSafeLeverageUp(params: SafeLeverageUpParams): Promise<Hash> {
  const account = requireAccount();
  const plan = await planSafeLeverageUp(params, account);
  await simulateSafeBatch(account, plan.steps);
  return sendTxCalls(plan.steps, { batchOnly: NEEDS_BATCH });
}

/** Deleverage from a Safe, the same way. */
export async function txSafeLeverageDown(params: SafeLeverageDownParams): Promise<Hash> {
  const account = requireAccount();
  const plan = await planSafeLeverageDown(params, account);
  await simulateSafeBatch(account, plan.steps);
  return sendTxCalls(plan.steps, { batchOnly: NEEDS_BATCH });
}
