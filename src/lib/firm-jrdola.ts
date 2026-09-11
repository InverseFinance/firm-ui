// jrDOLA (Junior Tranche) transactions & reads — ported from inverse-web util/junior.ts.
//  - stake: deposit DOLA (via the helper, with a min-shares guard) or sDOLA (direct)
//    → receive jrDOLA. Staking is instant.
//  - unstake: a queued withdrawal — queue in the escrow, wait a dynamic delay, then
//    complete within an exit window (or cancel). Withdrawals always return sDOLA.
import {
  getAccount,
  readContract,
  writeContract,
  waitForTransactionReceipt,
  simulateContract,
} from "@wagmi/core";
import { parseUnits, formatUnits, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ADDRESSES } from "@/config/addresses";
import { ensureAllowance } from "@/lib/firm-tx";
import { emitTxHash } from "@/lib/tx-events";

const DOLA = ADDRESSES.DOLA as Address;
const SDOLA = ADDRESSES.sDola as Address;
const JDOLA = ADDRESSES.jdola as Address;
const JDOLA_HELPER = ADDRESSES.jdolaHelper as Address;
const ESCROW = ADDRESSES.juniorEscrow as Address;
const WITHDRAW_MODEL = ADDRESSES.juniorWithdrawModel as Address;

// escrow limits (util/junior.ts)
export const MAX_WITHDRAW_DELAY = 5_184_000; // 60 days, in seconds
const WITHDRAW_SLIPPAGE_FACTOR = 1.01;

export const JDOLA_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "totalSupply", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "totalAssets", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "deposit", stateMutability: "nonpayable", inputs: [{ type: "uint256" }, { type: "address" }], outputs: [] },
] as const;

const HELPER_ABI = [
  {
    type: "function",
    name: "depositDola",
    stateMutability: "nonpayable",
    inputs: [{ type: "uint256", name: "dolaAmount" }, { type: "uint256", name: "minSharesOut" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

export const ESCROW_ABI = [
  { type: "function", name: "queueWithdrawal", stateMutability: "nonpayable", inputs: [{ type: "uint256" }, { type: "uint256" }], outputs: [] },
  { type: "function", name: "completeWithdraw", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "cancelWithdrawal", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "withdrawAmounts", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "exitWindows",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [{ type: "tuple", components: [{ type: "uint128", name: "start" }, { type: "uint128", name: "end" }] }],
  },
] as const;

const WITHDRAW_MODEL_ABI = [
  {
    type: "function",
    name: "getWithdrawDelay",
    // non-view on-chain, but safe to eth_call for an estimate
    stateMutability: "nonpayable",
    inputs: [{ type: "uint256" }, { type: "uint256" }, { type: "address" }],
    outputs: [{ type: "uint256" }],
  },
] as const;

function requireAccount(): Address {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Wallet not connected");
  return address;
}

async function confirmTx(hash: Hash): Promise<void> {
  emitTxHash(hash);
  await waitForTransactionReceipt(wagmiConfig, { hash });
}

/**
 * Stake into jrDOLA from DOLA (via the helper, with a 0.1% min-shares guard) or
 * from sDOLA (direct deposit). `amount` is in the chosen input token's units.
 */
export async function txStakeJrDola(
  amount: string,
  fromDola: boolean,
  sDolaExRate: number,
  jrDolaExRate: number,
): Promise<Hash> {
  const account = requireAccount();
  const amt = parseUnits(amount || "0", 18);
  if (amt <= 0n) throw new Error("Enter an amount");

  if (fromDola) {
    await ensureAllowance(DOLA, JDOLA_HELPER, amt);
    // DOLA → sDOLA → jrDOLA shares, minus 0.1% slippage
    const minShares = parseUnits(
      ((parseFloat(amount) / (sDolaExRate || 1) / (jrDolaExRate || 1)) * 0.999).toFixed(18),
      18,
    );
    const hash = await writeContract(wagmiConfig, {
      address: JDOLA_HELPER,
      abi: HELPER_ABI,
      functionName: "depositDola",
      args: [amt, minShares],
    });
    await confirmTx(hash);
    return hash;
  }

  await ensureAllowance(SDOLA, JDOLA, amt);
  const hash = await writeContract(wagmiConfig, {
    address: JDOLA,
    abi: JDOLA_ABI,
    functionName: "deposit",
    args: [amt, account],
  });
  await confirmTx(hash);
  return hash;
}

/**
 * Estimated withdrawal delay in seconds.
 *
 * `totalWithdrawingRaw` is the total jrDOLA that will be sitting in the escrow
 * once this withdrawal is queued — everyone's shares, not just this account's.
 * The model prices the exit queue as a whole, so passing only the user's amount
 * badly understates the delay whenever others are already queued, and the
 * resulting cap makes `queueWithdrawal` revert.
 */
export async function estimateWithdrawDelay(
  totalSupplyRaw: bigint,
  totalWithdrawingRaw: bigint,
  account: Address,
): Promise<number> {
  const { result } = await simulateContract(wagmiConfig, {
    address: WITHDRAW_MODEL,
    abi: WITHDRAW_MODEL_ABI,
    functionName: "getWithdrawDelay",
    args: [totalSupplyRaw, totalWithdrawingRaw, account],
    account,
  });
  return Number(result);
}

/**
 * Queue a withdrawal of `amountJrDolaRaw` jrDOLA shares. `expectedDelaySecs` is the
 * estimated delay; the on-chain cap is that + 1% (bounded to 60 days).
 */
export async function txQueueWithdrawal(amountJrDolaRaw: bigint, expectedDelaySecs: number): Promise<Hash> {
  if (amountJrDolaRaw <= 0n) throw new Error("Nothing to withdraw");
  await ensureAllowance(JDOLA, ESCROW, amountJrDolaRaw);
  const withSlippage = Math.ceil(3600 + expectedDelaySecs * WITHDRAW_SLIPPAGE_FACTOR);
  const maxDelay = BigInt(Math.min(withSlippage, MAX_WITHDRAW_DELAY));
  const hash = await writeContract(wagmiConfig, {
    address: ESCROW,
    abi: ESCROW_ABI,
    functionName: "queueWithdrawal",
    args: [amountJrDolaRaw, maxDelay],
  });
  await confirmTx(hash);
  return hash;
}

/**
 * Re-open the exit window on a withdrawal that expired before it was completed.
 *
 * Queuing zero adds no new shares — the escrow re-runs the delay on the amount
 * already sitting in it and stamps a fresh window. That's the only way back to a
 * usable window: `completeWithdraw` reverts once the old one has closed, so the
 * alternative is cancelling and starting the whole queue again.
 *
 * `expectedDelaySecs` must be estimated for the escrow's *total* queued shares —
 * which already include this account's, since they were transferred in when the
 * withdrawal was first queued. The escrow checks the recomputed delay against the
 * cap, and a cap even one second short reverts.
 */
export async function txRenewWithdrawal(expectedDelaySecs: number): Promise<Hash> {
  requireAccount();
  const withSlippage = Math.ceil(3600 + expectedDelaySecs * WITHDRAW_SLIPPAGE_FACTOR);
  const maxDelay = BigInt(Math.min(withSlippage, MAX_WITHDRAW_DELAY));
  const hash = await writeContract(wagmiConfig, {
    address: ESCROW,
    abi: ESCROW_ABI,
    functionName: "queueWithdrawal",
    args: [0n, maxDelay],
  });
  await confirmTx(hash);
  return hash;
}

export async function txCompleteWithdraw(): Promise<Hash> {
  requireAccount();
  const hash = await writeContract(wagmiConfig, {
    address: ESCROW,
    abi: ESCROW_ABI,
    functionName: "completeWithdraw",
    args: [],
  });
  await confirmTx(hash);
  return hash;
}

export async function txCancelWithdrawal(): Promise<Hash> {
  requireAccount();
  const hash = await writeContract(wagmiConfig, {
    address: ESCROW,
    abi: ESCROW_ABI,
    functionName: "cancelWithdrawal",
    args: [],
  });
  await confirmTx(hash);
  return hash;
}

/** Read the connected user's jrDOLA share balance (raw + number). */
export async function fetchJrDolaBalance(account: Address): Promise<{ raw: bigint; num: number }> {
  const raw = (await readContract(wagmiConfig, {
    address: JDOLA,
    abi: JDOLA_ABI,
    functionName: "balanceOf",
    args: [account],
  })) as bigint;
  return { raw, num: Number(formatUnits(raw, 18)) };
}
