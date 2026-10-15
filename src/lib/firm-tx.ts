// Core FiRM transactions built on @wagmi/core + viem.
// These map 1:1 to the direct market-contract methods (no helper / no signature),
// which cover deposit, withdraw, borrow, repay and the combined flows.
import {
  readContract,
  writeContract,
  waitForTransactionReceipt,
  getAccount,
} from "@wagmi/core";
import { parseUnits, formatUnits, maxUint256, type Address, type Hash } from "viem";
import { wagmiConfig, httpPublicClient } from "@/lib/wagmi";
import { ERC20_ABI, F2_MARKET_ABI, F2_HELPER_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { getFirmSignature } from "@/lib/firm-sign";
import { emitTxHash } from "@/lib/tx-events";
import type { FirmMarket } from "@/types/firm";

const DOLA = ADDRESSES.DOLA as Address;

/** Surface a submitted tx hash (for the pending toast's Etherscan link), then await its receipt. */
async function confirmTx(hash: Hash): Promise<void> {
  emitTxHash(hash);
  await waitForTransactionReceipt(wagmiConfig, { hash });
}

export function requireAccount(): Address {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Wallet not connected");
  return address;
}

/** Ensure `spender` is approved to pull at least `amount` of `token` from the user. */
export async function ensureAllowance(token: Address, spender: Address, amount: bigint) {
  const owner = requireAccount();
  const allowance = (await readContract(wagmiConfig, {
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: [owner, spender],
  })) as bigint;

  if (allowance >= amount) return;

  const hash = await writeContract(wagmiConfig, {
    address: token,
    abi: ERC20_ABI,
    functionName: "approve",
    args: [spender, maxUint256],
  });
  await confirmTx(hash);
}

async function send(market: FirmMarket, functionName: string, args: readonly unknown[], value?: bigint): Promise<Hash> {
  const hash = await writeContract(wagmiConfig, {
    address: market.address as Address,
    abi: F2_MARKET_ABI,
    functionName: functionName as never,
    args: args as never,
    value,
  });
  await confirmTx(hash);
  return hash;
}

const col = (m: FirmMarket, amount: string) => parseUnits(amount || "0", m.decimals ?? 18);
const dola = (amount: string) => parseUnits(amount || "0", 18);

/** Deposit collateral from the wallet into `recipient`'s position, the connected account's by default. */
export async function txDeposit(market: FirmMarket, amount: string, recipient?: Address): Promise<Hash> {
  const account = requireAccount();
  const amt = col(market, amount);
  await ensureAllowance(market.collateral as Address, market.address as Address, amt);
  return send(market, "deposit", [recipient ?? account, amt]);
}

export async function txWithdraw(market: FirmMarket, amount: string): Promise<Hash> {
  return send(market, "withdraw", [col(market, amount)]);
}

export async function txBorrow(market: FirmMarket, amount: string): Promise<Hash> {
  return send(market, "borrow", [dola(amount)]);
}

export async function txRepay(market: FirmMarket, amount: string): Promise<Hash> {
  const account = requireAccount();
  const amt = dola(amount);
  await ensureAllowance(DOLA, market.address as Address, amt);
  return send(market, "repay", [account, amt]);
}

export async function txDepositAndBorrow(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
): Promise<Hash> {
  const dep = col(market, depositAmount);
  if (dep > 0n) {
    await ensureAllowance(market.collateral as Address, market.address as Address, dep);
  }
  return send(market, "depositAndBorrow", [dep, dola(borrowAmount)]);
}

export async function txRepayAndWithdraw(
  market: FirmMarket,
  repayAmount: string,
  withdrawAmount: string,
): Promise<Hash> {
  const rep = dola(repayAmount);
  if (rep > 0n) {
    await ensureAllowance(DOLA, market.address as Address, rep);
  }
  return send(market, "repayAndWithdraw", [rep, col(market, withdrawAmount)]);
}

// ---------------------------------------------------------------------------
// DBR auto-buy (curve-v2 helper, ported from util/f2.ts f2approxDbrAndDolaNeeded
// + f2depositAndBorrowHelper). The helper borrows extra DOLA, swaps it for DBR
// on Curve and sends the DBR to the borrower — all in one tx, authorized via an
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

export async function approxDbrAndDolaNeeded(
  borrowAmount: bigint,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<DbrApprox> {
  const durationSecs = BigInt(Math.round(durationDays)) * ONE_DAY_SECS;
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
  const maxDola = dolaForDbrWithSlippage + borrowAmount;
  const minDbr = (dbrNeeded * amountBps) / 10000n;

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
  const dep = col(market, depositAmount);
  const borrow = dola(borrowAmount);
  if (borrow <= 0n) throw new Error("Nothing to borrow");

  const approx = await approxDbrAndDolaNeeded(borrow, durationDays, slippagePerc);

  if (dep > 0n) {
    await ensureAllowance(market.collateral as Address, ADDRESSES.f2helper, dep);
  }

  const sig = await getFirmSignature(market.address as Address, approx.maxDola, "BorrowOnBehalf");

  const isBorrowOnly = dep === 0n;
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: isBorrowOnly ? "buyDbrAndBorrowOnBehalf" : "depositBuyDbrAndBorrowOnBehalf",
    args: isBorrowOnly
      ? [market.address as Address, borrow, approx.dolaForDbrWithSlippage, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s]
      : [market.address as Address, dep, borrow, approx.dolaForDbrWithSlippage, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
  } as never);
  await confirmTx(hash);
  return hash;
}

/**
 * Extend an existing loan: buy DBR for `durationDays` covering the market debt,
 * paid for by borrowing the DBR cost (added to the debt). Ported from
 * f2ExtendMarketLoan: borrow param is 0, the signed amount is dolaForDbr.
 */
export async function txExtendLoan(
  market: FirmMarket,
  marketUserDebt: number,
  durationDays: number,
  slippagePerc: string | number = DEFAULT_DBR_BUY_SLIPPAGE,
): Promise<Hash> {
  if (marketUserDebt <= 0) throw new Error("No debt to extend");
  const debtBn = parseUnits(marketUserDebt.toFixed(8), 18);
  const approx = await approxDbrAndDolaNeeded(debtBn, durationDays, slippagePerc);

  const sig = await getFirmSignature(market.address as Address, approx.dolaForDbr, "BorrowOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "buyDbrAndBorrowOnBehalf",
    args: [market.address as Address, 0n, approx.dolaForDbr, approx.minDbr, sig.deadline, sig.v, sig.r, sig.s],
  });
  await confirmTx(hash);
  return hash;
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
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "depositNativeEthOnBehalf",
    args: [market.address as Address],
    value: dola(amount), // ETH, 18 decimals
  });
  await confirmTx(hash);
  return hash;
}

export async function txWithdrawNative(market: FirmMarket, amount: string): Promise<Hash> {
  const wd = col(market, amount);
  const sig = await getFirmSignature(market.address as Address, wd, "WithdrawOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "withdrawNativeEthOnBehalf",
    args: [market.address as Address, wd, sig.deadline, sig.v, sig.r, sig.s],
  });
  await confirmTx(hash);
  return hash;
}

export async function txDepositNativeAndBorrow(
  market: FirmMarket,
  depositAmount: string,
  borrowAmount: string,
): Promise<Hash> {
  const borrow = dola(borrowAmount);
  const sig = await getFirmSignature(market.address as Address, borrow, "BorrowOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "depositNativeEthAndBorrowOnBehalf",
    args: [market.address as Address, borrow, sig.deadline, sig.v, sig.r, sig.s],
    value: dola(depositAmount),
  });
  await confirmTx(hash);
  return hash;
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
  const sig = await getFirmSignature(market.address as Address, approx.maxDola, "BorrowOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "depositNativeEthBuyDbrAndBorrowOnBehalf",
    args: [
      market.address as Address,
      borrow,
      approx.dolaForDbrWithSlippage,
      approx.minDbr,
      sig.deadline,
      sig.v,
      sig.r,
      sig.s,
    ],
    value: dola(depositAmount),
  });
  await confirmTx(hash);
  return hash;
}

export async function txRepayAndWithdrawNative(
  market: FirmMarket,
  repayAmount: string,
  withdrawAmount: string,
): Promise<Hash> {
  const repay = dola(repayAmount);
  const withdraw = col(market, withdrawAmount);
  // the helper pulls the DOLA to repay
  if (repay > 0n) await ensureAllowance(DOLA, ADDRESSES.f2helper, repay);
  const sig = await getFirmSignature(market.address as Address, withdraw, "WithdrawOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "repayAndWithdrawNativeEthOnBehalf",
    args: [market.address as Address, repay, withdraw, sig.deadline, sig.v, sig.r, sig.s],
  });
  await confirmTx(hash);
  return hash;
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

  await ensureAllowance(ADDRESSES.DBR, ADDRESSES.f2helper, dbrToSell);
  if (repay > 0n) await ensureAllowance(DOLA, ADDRESSES.f2helper, repay);

  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: "sellDbrAndRepayOnBehalf",
    args: [market.address as Address, repay, minDolaOut, dbrToSell],
  });
  await confirmTx(hash);
  return hash;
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

  await ensureAllowance(ADDRESSES.DBR, ADDRESSES.f2helper, dbrToSell);
  if (repay > 0n) await ensureAllowance(DOLA, ADDRESSES.f2helper, repay);

  const sig = await getFirmSignature(market.address as Address, withdraw, "WithdrawOnBehalf");
  const hash = await writeContract(wagmiConfig, {
    address: ADDRESSES.f2helper,
    abi: F2_HELPER_ABI,
    functionName: withdrawAsNativeEth
      ? "sellDbrRepayAndWithdrawNativeEthOnBehalf"
      : "sellDbrRepayAndWithdrawOnBehalf",
    args: [market.address as Address, repay, minDolaOut, dbrToSell, withdraw, sig.deadline, sig.v, sig.r, sig.s],
  });
  await confirmTx(hash);
  return hash;
}
