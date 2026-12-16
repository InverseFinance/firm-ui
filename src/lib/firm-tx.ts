// Core FiRM transactions built on @wagmi/core + viem.
// These map 1:1 to the direct market-contract methods (no helper / no signature),
// which cover deposit, withdraw, borrow, repay and the combined flows. They go out
// through lib/tx-send, which puts the approvals in the same transaction as the
// action when the wallet batches, and follows a Safe's until it's executed.
import { readContract, getAccount } from "@wagmi/core";
import { parseAbi, parseUnits, formatUnits, type Address, type Hash } from "viem";
import { wagmiConfig, httpPublicClient } from "@/lib/wagmi";
import { AERO_ROUTER_ABI, ERC20_ABI, CURVE_DBR_POOL_ABI, F2_MARKET_ABI, F2_HELPER_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { apiGet } from "@/lib/api";
import { getFirmSignature } from "@/lib/firm-sign";
import { accountCanSignPermits, approval, contractCall, deferred, sendTxCalls, type TxStep } from "@/lib/tx-send";
import type { FirmMarket } from "@/types/firm";

const DOLA = ADDRESSES.DOLA as Address;

export function requireAccount(): Address {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Wallet not connected");
  return address;
}

const at = (market: FirmMarket) => market.address as Address;
const col = (m: FirmMarket, amount: string) => parseUnits(amount || "0", m.decimals ?? 18);
const dola = (amount: string) => parseUnits(amount || "0", 18);

/** Deposit collateral from the wallet into `recipient`'s position, the connected account's by default. */
export async function txDeposit(market: FirmMarket, amount: string, recipient?: Address): Promise<Hash> {
  const account = requireAccount();
  const amt = col(market, amount);
  return sendTxCalls([
    approval(market.collateral as Address, at(market), amt),
    contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "deposit", args: [recipient ?? account, amt] }),
  ]);
}

export async function txWithdraw(market: FirmMarket, amount: string): Promise<Hash> {
  return sendTxCalls([
    contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "withdraw", args: [col(market, amount)] }),
  ]);
}

export async function txBorrow(market: FirmMarket, amount: string): Promise<Hash> {
  return sendTxCalls([
    contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "borrow", args: [dola(amount)] }),
  ]);
}

export async function txRepay(market: FirmMarket, amount: string): Promise<Hash> {
  const account = requireAccount();
  const amt = dola(amount);
  return sendTxCalls([
    approval(DOLA, at(market), amt),
    contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "repay", args: [account, amt] }),
  ]);
}

export async function txDepositAndBorrow(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
): Promise<Hash> {
  const dep = col(market, depositAmount);
  return sendTxCalls([
    approval(market.collateral as Address, at(market), dep),
    contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "depositAndBorrow", args: [dep, dola(borrowAmount)] }),
  ]);
}

export async function txRepayAndWithdraw(
  market: FirmMarket,
  repayAmount: string,
  withdrawAmount: string,
): Promise<Hash> {
  const rep = dola(repayAmount);
  return sendTxCalls([
    approval(DOLA, at(market), rep),
    contractCall({
      address: at(market),
      abi: F2_MARKET_ABI,
      functionName: "repayAndWithdraw",
      args: [rep, col(market, withdrawAmount)],
    }),
  ]);
}

// ---------------------------------------------------------------------------
// DBR auto-buy (curve-v2 helper, ported from util/f2.ts f2approxDbrAndDolaNeeded
// + f2depositAndBorrowHelper). The helper borrows extra DOLA, swaps it for DBR
// and sends the DBR to the borrower — all in one tx, authorized via an
// EIP-712 BorrowOnBehalf permit.
// ---------------------------------------------------------------------------

const ONE_DAY_SECS = 86_400n;
const CURVE_HELPER_ITERATIONS = 20n;
export const DEFAULT_DBR_BUY_SLIPPAGE = "0.3"; // percent

export type DbrApprox = {
  dolaForDbr: bigint; // DOLA spent to buy DBR (no slippage)
  dolaForDbrWithSlippage: bigint; // max DOLA spent on DBR (passed to helper)
  maxDola: bigint; // total DOLA borrowed incl. DBR cost (signed amount)
  dbrNeeded: bigint;
  minDbr: bigint; // min DBR out (passed to helper)
  // numeric mirrors for UI
  dolaForDbrNum: number;
  dolaForDbrWithSlippageNum: number;
  maxDolaNum: number;
  dbrNeededNum: number;
  minDbrNum: number;
};

/** The adapter exposes the Aero pool but doesn't implement Curve's get_dy. */
async function usesAeroDbr(): Promise<boolean> {
  const address = await readContract(wagmiConfig, {
    address: ADDRESSES.f2helper, abi: F2_HELPER_ABI, functionName: "curvePool",
  });
  if (address.toLowerCase() === ADDRESSES.dbrDolaCurvePool.toLowerCase()) return false;
  const pool = await readContract(wagmiConfig, {
    address, abi: parseAbi(["function POOL() view returns (address)"]), functionName: "POOL",
  });
  if (pool.toLowerCase() !== ADDRESSES.dbrDolaAeroPool.toLowerCase()) throw new Error("Unknown DBR pool");
  return true;
}

export async function approxDbrAndDolaNeeded(
  borrowAmount: bigint,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<DbrApprox> {
  const durationSecs = BigInt(Math.ceil(durationDays * Number(ONE_DAY_SECS)));
  if (borrowAmount <= 0n || durationSecs <= 0n) throw new Error("Enter an amount and duration");
  if (await usesAeroDbr()) {
    const bps = Math.round(Number(slippagePerc) * 100);
    const quote = await apiGet<{ pool: string; timestamp: number; dolaIn: string; dbrOut: string; minDbr: string }>(
      `/dbr/quote?amount=${borrowAmount}&durationSecs=${durationSecs}&slippageBps=${bps}`,
      { cache: "no-store" },
    );
    const cost = BigInt(quote.dolaIn);
    const out = BigInt(quote.dbrOut);
    const min = (out * BigInt(10000 - bps)) / 10000n;
    if (
      quote.pool.toLowerCase() !== ADDRESSES.dbrDolaAeroPool.toLowerCase() || !(quote.timestamp > Date.now() - 60_000) ||
      cost <= 0n || min !== BigInt(quote.minDbr) || min * 365n * ONE_DAY_SECS < (borrowAmount + cost) * durationSecs
    ) throw new Error("Could not cover this duration with the quoted DBR");
    // The Aero quote already covers slippage and the extra debt: spend exactly this amount.
    return dbrApprox(borrowAmount, cost, cost, out, min);
  }
  const call = {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "approximateDolaAndDbrNeeded",
    args: [borrowAmount, durationSecs, CURVE_HELPER_ITERATIONS],
  } as const;
  let result: readonly [bigint, bigint];
  try {
    result = (await readContract(wagmiConfig, call)) as readonly [bigint, bigint];
  } catch (e) {
    console.log(e)
    // Retry once over the configured HTTP RPC in case the wallet-connector
    // transport hiccuped. Note: deterministic reverts (e.g. the Curve math
    // failing with "Unsafe value for y" on very large amounts) fail on both
    // paths and surface to the UI as "Could not estimate the DBR cost".
    result = (await httpPublicClient.readContract(call)) as readonly [bigint, bigint];
  }
  const [dolaForDbr, dbrNeeded] = result;

  const slip = parseFloat(String(slippagePerc));
  const costBps = BigInt(Math.round(10000 + slip * 100));
  const amountBps = BigInt(Math.round(10000 - slip * 100));
  const dolaForDbrWithSlippage = (dolaForDbr * costBps) / 10000n;
  const minDbr = (dbrNeeded * amountBps) / 10000n;
  return dbrApprox(borrowAmount, dolaForDbr, dolaForDbrWithSlippage, dbrNeeded, minDbr);
}

function dbrApprox(
  borrowAmount: bigint,
  dolaForDbr: bigint,
  dolaForDbrWithSlippage: bigint,
  dbrNeeded: bigint,
  minDbr: bigint,
): DbrApprox {
  const maxDola = dolaForDbrWithSlippage + borrowAmount;

  const n = (v: bigint) => Number(formatUnits(v, 18));
  return {
    dolaForDbr,
    dolaForDbrWithSlippage,
    maxDola,
    dbrNeeded,
    minDbr,
    dolaForDbrNum: n(dolaForDbr),
    dolaForDbrWithSlippageNum: n(dolaForDbrWithSlippage),
    maxDolaNum: n(maxDola),
    dbrNeededNum: n(dbrNeeded),
    minDbrNum: n(minDbr),
  };
}

/** A Safe borrows the DBR cost itself. Only ALE can call its Aero adapter. */
export async function buyDbrSteps(dolaIn: bigint, minDbr: bigint, account: Address, deadline: number): Promise<TxStep[]> {
  const helper = { address: ADDRESSES.f2helper, abi: F2_HELPER_ABI } as const;
  const pool = await readContract(wagmiConfig, { ...helper, functionName: "curvePool" });
  if (pool.toLowerCase() !== ADDRESSES.dbrDolaCurvePool.toLowerCase()) {
    const router = ADDRESSES.aeroRouter;
    const approve = (amount: bigint) =>
      contractCall({ address: DOLA, abi: ERC20_ABI, functionName: "approve", args: [router, amount] });
    // Exact output reverts on a short fill. Reset the allowance for any unspent DOLA.
    return [
      approve(dolaIn),
      contractCall({
        address: router,
        abi: AERO_ROUTER_ABI,
        functionName: "exactOutputSingle",
        args: [{
          tokenIn: DOLA,
          tokenOut: ADDRESSES.DBR,
          tickSpacing: 50,
          recipient: account,
          deadline: BigInt(deadline),
          amountOut: minDbr,
          amountInMaximum: dolaIn,
          sqrtPriceLimitX96: 0n,
        }],
      }),
      approve(0n),
    ];
  }

  const [dolaIndex, dbrIndex] = await Promise.all([
    readContract(wagmiConfig, { ...helper, functionName: "dolaIndex" }),
    readContract(wagmiConfig, { ...helper, functionName: "dbrIndex" }),
  ]);
  return [
    approval(DOLA, pool, dolaIn),
    contractCall({
      address: pool,
      abi: CURVE_DBR_POOL_ABI,
      functionName: "exchange",
      args: [dolaIndex, dbrIndex, dolaIn, minDbr, account],
    }),
  ];
}

async function sendSafeDbrBuy(account: Address, dolaIn: bigint, minDbr: bigint, steps: TxStep[]): Promise<Hash> {
  const { chainTime, SAFE_SWAP_VALIDITY_S, simulateSafeBatch } = await import("@/lib/firm-safe-leverage");
  const deadline = (await chainTime()) + SAFE_SWAP_VALIDITY_S;
  steps.push(...(await buyDbrSteps(dolaIn, minDbr, account, deadline)));
  if ((await simulateSafeBatch(account, steps)) === undefined) throw new Error("Couldn't simulate the Safe's DBR purchase");
  return sendTxCalls(steps, {
    batchOnly: "Borrowing and buying DBR require a wallet that can batch calls.",
    expiresAt: deadline * 1000,
  });
}

/**
 * Deposit (optional) + borrow + auto-buy DBR for `durationDays`, in one tx via
 * the FiRM helper. With no deposit it falls back to buyDbrAndBorrowOnBehalf.
 * Collateral approval goes to the HELPER (it pulls then deposits on behalf).
 */
export async function txDepositAndBorrowWithDbr(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<Hash> {
  const account = requireAccount();
  const dep = col(market, depositAmount);
  const borrow = dola(borrowAmount);
  if (borrow <= 0n) throw new Error("Nothing to borrow");

  if (!(await accountCanSignPermits())) {
    const approx = await approxDbrAndDolaNeeded(borrow, durationDays, slippagePerc);
    // a Safe borrows the DBR's cost along with the loan and buys the DBR itself
    return sendSafeDbrBuy(account, approx.dolaForDbrWithSlippage, approx.minDbr, [
      approval(market.collateral as Address, at(market), dep),
      dep > 0n
        ? contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "depositAndBorrow", args: [dep, approx.maxDola] })
        : contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "borrow", args: [approx.maxDola] }),
    ]);
  }

  const isBorrowOnly = dep === 0n;
  return sendTxCalls([
    approval(market.collateral as Address, ADDRESSES.f2helper, dep),
    // quote and sign once the approval is confirmed
    deferred(async () => {
      const approx = await approxDbrAndDolaNeeded(borrow, durationDays, slippagePerc);
      const sig = await getFirmSignature(at(market), approx.maxDola, "BorrowOnBehalf");
      return isBorrowOnly
        ? contractCall({
            address: ADDRESSES.f2helper,
            abi: F2_HELPER_ABI,
            functionName: "buyDbrAndBorrowOnBehalf",
            args: [at(market), borrow, approx.dolaForDbrWithSlippage, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
          })
        : contractCall({
            address: ADDRESSES.f2helper,
            abi: F2_HELPER_ABI,
            functionName: "depositBuyDbrAndBorrowOnBehalf",
            args: [at(market), dep, borrow, approx.dolaForDbrWithSlippage, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
          });
    }),
  ]);
}

/**
 * Extend an existing loan: buy DBR for `durationDays` covering the market debt,
 * paid for by borrowing the DBR cost (added to the debt). Ported from
 * f2ExtendMarketLoan: borrow param is 0, the signed amount is dolaForDbr.
 */
export async function txExtendLoan(
  market: FirmMarket,
  marketUserDebt: bigint,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<Hash> {
  const account = requireAccount();
  if (marketUserDebt <= 0n) throw new Error("No debt to extend");
  const approx = await approxDbrAndDolaNeeded(marketUserDebt, durationDays, slippagePerc);

  if (!(await accountCanSignPermits())) {
    // a Safe borrows the DBR's cost and buys the DBR itself, in one batch
    return sendSafeDbrBuy(account, approx.dolaForDbr, approx.minDbr, [
      contractCall({ address: at(market), abi: F2_MARKET_ABI, functionName: "borrow", args: [approx.dolaForDbr] }),
    ]);
  }

  return sendTxCalls([
    deferred(async () => {
      const sig = await getFirmSignature(at(market), approx.dolaForDbr, "BorrowOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: "buyDbrAndBorrowOnBehalf",
        args: [at(market), 0n, approx.dolaForDbr, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
      });
    }),
  ]);
}

// ---------------------------------------------------------------------------
// DBR auto-sell on repay (ported from f2sellAndRepayHelper / f2sellAndWithdrawHelper).
// The helper sells the user's DBR on Curve and puts the proceeds toward the
// repayment; the user covers the remainder in DOLA. DBR + DOLA are pulled by
// the HELPER, so both allowances target it.
// ---------------------------------------------------------------------------

/** min DOLA out for selling `dbrAmount` DBR at `dbrPriceInDola`, with slippage. */
// ---------------------------------------------------------------------------
// Native-ETH convenience for the WETH market (ported from util/f2.ts native
// flows). The helper wraps incoming ETH / unwraps outgoing WETH; withdrawals
// and borrows are authorized via the usual EIP-712 permits signed for the helper.
// ---------------------------------------------------------------------------

export async function txDepositNative(market: FirmMarket, amount: string): Promise<Hash> {
  return sendTxCalls([
    contractCall({
      address: ADDRESSES.f2helper,
      abi: F2_HELPER_ABI,
      functionName: "depositNativeEthOnBehalf",
      args: [at(market)],
      value: dola(amount), // ETH, 18 decimals
    }),
  ]);
}

export async function txWithdrawNative(market: FirmMarket, amount: string): Promise<Hash> {
  const wd = col(market, amount);
  return sendTxCalls([
    deferred(async () => {
      const sig = await getFirmSignature(at(market), wd, "WithdrawOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: "withdrawNativeEthOnBehalf",
        args: [at(market), wd, sig.deadline, sig.v, sig.r, sig.s],
      });
    }),
  ]);
}

export async function txDepositNativeAndBorrow(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
): Promise<Hash> {
  const borrow = dola(borrowAmount);
  return sendTxCalls([
    deferred(async () => {
      const sig = await getFirmSignature(at(market), borrow, "BorrowOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: "depositNativeEthAndBorrowOnBehalf",
        args: [at(market), borrow, sig.deadline, sig.v, sig.r, sig.s],
        value: dola(depositAmount),
      });
    }),
  ]);
}

export async function txDepositNativeAndBorrowWithDbr(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<Hash> {
  const borrow = dola(borrowAmount);
  if (borrow <= 0n) throw new Error("Nothing to borrow");
  const approx = await approxDbrAndDolaNeeded(borrow, durationDays, slippagePerc);
  return sendTxCalls([
    deferred(async () => {
      const sig = await getFirmSignature(at(market), approx.maxDola, "BorrowOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: "depositNativeEthBuyDbrAndBorrowOnBehalf",
        args: [at(market), borrow, approx.dolaForDbrWithSlippage, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
        value: dola(depositAmount),
      });
    }),
  ]);
}

export async function txRepayAndWithdrawNative(
  market: FirmMarket,
  repayAmount: string,
  withdrawAmount: string,
): Promise<Hash> {
  const repay = dola(repayAmount);
  const withdraw = col(market, withdrawAmount);
  return sendTxCalls([
    // the helper pulls the DOLA to repay
    approval(DOLA, ADDRESSES.f2helper, repay),
    deferred(async () => {
      const sig = await getFirmSignature(at(market), withdraw, "WithdrawOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: "repayAndWithdrawNativeEthOnBehalf",
        args: [at(market), repay, withdraw, sig.deadline, sig.v, sig.r, sig.s],
      });
    }),
  ]);
}

export function minDolaForDbrSale(
  dbrAmount: number,
  dbrPriceInDola: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): number {
  return dbrAmount * dbrPriceInDola * (1 - parseFloat(String(slippagePerc)) / 100);
}

export async function txSellDbrAndRepay(
  market: FirmMarket,
  repayAmount: string,
  dbrSellAmount: string,
  minDolaOutNum: number,
): Promise<Hash> {
  const repay = dola(repayAmount);
  const dbrToSell = dola(dbrSellAmount);
  const minDolaOut = parseUnits(minDolaOutNum.toFixed(8), 18);

  return sendTxCalls([
    approval(ADDRESSES.DBR, ADDRESSES.f2helper, dbrToSell),
    approval(DOLA, ADDRESSES.f2helper, repay),
    contractCall({
      address: ADDRESSES.f2helper,
      abi: F2_HELPER_ABI,
      functionName: "sellDbrAndRepayOnBehalf",
      args: [at(market), repay, minDolaOut, dbrToSell],
    }),
  ]);
}

export async function txSellDbrRepayAndWithdraw(
  market: FirmMarket,
  repayAmount: string,
  withdrawAmount: string,
  dbrSellAmount: string,
  minDolaOutNum: number,
  withdrawAsNativeEth = false,
): Promise<Hash> {
  const repay = dola(repayAmount);
  const withdraw = col(market, withdrawAmount);
  const dbrToSell = dola(dbrSellAmount);
  const minDolaOut = parseUnits(minDolaOutNum.toFixed(8), 18);

  return sendTxCalls([
    approval(ADDRESSES.DBR, ADDRESSES.f2helper, dbrToSell),
    approval(DOLA, ADDRESSES.f2helper, repay),
    deferred(async () => {
      const sig = await getFirmSignature(at(market), withdraw, "WithdrawOnBehalf");
      return contractCall({
        address: ADDRESSES.f2helper,
        abi: F2_HELPER_ABI,
        functionName: withdrawAsNativeEth ? "sellDbrRepayAndWithdrawNativeEthOnBehalf" : "sellDbrRepayAndWithdrawOnBehalf",
        args: [at(market), repay, minDolaOut, dbrToSell, withdraw, sig.deadline, sig.v, sig.r, sig.s],
      });
    }),
  ]);
}
