// Every FiRM transaction goes out through here: the calls it takes, approvals
// first, as one atomic batch when the wallet can (EIP-5792: a Safe, a smart
// account), one transaction each otherwise, and followed to its end. A Safe's
// end is its owners executing it, maybe days later: followed through its own
// queue (lib/safe) rather than a receipt that never comes for its hash.
import {
  getAccount,
  getBytecode,
  getCapabilities,
  getTransactionReceipt,
  readContract,
  sendCalls,
  sendTransaction,
  waitForCallsStatus,
  waitForTransactionReceipt,
  writeContract,
} from "@wagmi/core";
import {
  encodeFunctionData,
  maxUint256,
  WaitForCallsStatusTimeoutError,
  WaitForTransactionReceiptTimeoutError,
  type Abi,
  type Address,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type Hash,
  type Hex,
} from "viem";
import type { Connector } from "wagmi";
import { mainnet } from "wagmi/chains";
import { wagmiConfig } from "@/lib/wagmi";
import { ERC20_ABI } from "@/config/abis";
import { getQueryClient } from "@/lib/query-client";
import { fetchSafeAccount, safeExecutionStatus, SafeTxError, trackSafeTx, waitForSafeTx } from "@/lib/safe";
import { SAFE_WALLETCONNECT_ID } from "@/lib/safe-walletconnect";
import { currentTxLabel, emitBatchSent, emitSafeProposal, emitTxHash } from "@/lib/tx-events";
import { delegationOf } from "@/lib/eip7702";

/**
 * One call of a transaction. `write` keeps the contract call it encodes, so the
 * call sent as a transaction of its own goes through writeContract, which
 * decodes a revert with its ABI.
 */
export type TxCall = {
  to: Address;
  data: Hex;
  value?: bigint;
  write?: { abi: Abi; functionName: string; args?: readonly unknown[] };
};

/** An allowance the calls after it need, resolved as they're sent: nothing when there's enough. */
export type TxApproval = { approve: { token: Address; spender: Address; amount: bigint } };

/**
 * A call built only when its turn comes: once the transactions before it are
 * confirmed, or right before the batch it goes in. For one that takes a permit to
 * sign or a swap quote, whose deadlines run from then.
 */
export type TxDeferred = { deferred: () => Promise<TxCall> };

export type TxStep = TxCall | TxApproval | TxDeferred;

type WriteFunctionName<abi extends Abi> = ContractFunctionName<abi, "nonpayable" | "payable">;

/** A contract call, encoded for a batch and kept for a transaction of its own. */
export function contractCall<const abi extends Abi, functionName extends WriteFunctionName<abi>>(params: {
  address: Address;
  abi: abi;
  functionName: functionName;
  args: ContractFunctionArgs<abi, "nonpayable" | "payable", functionName>;
  value?: bigint;
}): TxCall {
  const { address, abi, functionName, args, value } = params;
  return {
    to: address,
    data: encodeFunctionData({ abi, functionName, args } as never),
    value,
    write: { abi, functionName, args: args as readonly unknown[] },
  };
}

/** `spender` pulling `amount` of `token` from the account in the calls that follow. */
export const approval = (token: Address, spender: Address, amount: bigint): TxApproval => ({
  approve: { token, spender, amount },
});

export const deferred = (build: () => Promise<TxCall>): TxDeferred => ({ deferred: build });

const approveCall = (token: Address, spender: Address, amount: bigint) =>
  contractCall({ address: token, abi: ERC20_ABI, functionName: "approve", args: [spender, amount] });

// ---------------------------------------------------------------------------
// What the connected wallet can do
// ---------------------------------------------------------------------------

/** Connected as a Safe: in Safe{Wallet}'s iframe, or the wallet list's Safe over WalletConnect. */
export const isSafeConnector = (connector?: Pick<Connector, "id">) =>
  connector?.id === "safe" || connector?.id === SAFE_WALLETCONNECT_ID;

// a wallet that doesn't answer (e.g. over WalletConnect, its app closed) can't batch for now
const CAPABILITIES_TIMEOUT_MS = 5_000;

/**
 * Whether the wallet runs several calls as one transaction: an EIP-5792 atomic
 * batch. `atomicBatch` is the capability's name before EIP-5792's final version,
 * and still the Safe App's. Not when the wallet would first upgrade the account
 * (MetaMask's "ready"): declining the upgrade would leave the action stuck, and on
 * FiRM an upgraded account has code, which the borrow controller only lets borrow
 * once whitelisted.
 */
async function readCanBatch(connector: Connector, address: Address): Promise<boolean> {
  // Safe{Wallet} batches, whether it's asked now or not (its tab may be closed)
  if (isSafeConnector(connector)) return true;
  try {
    const capabilities = (await Promise.race([
      getCapabilities(wagmiConfig, { account: address, chainId: mainnet.id, connector }),
      new Promise((_, reject) => setTimeout(() => reject(new Error("No answer")), CAPABILITIES_TIMEOUT_MS)),
    ])) as { atomic?: { status?: string }; atomicBatch?: { supported?: boolean } } | undefined;
    return capabilities?.atomic?.status === "supported" || capabilities?.atomicBatch?.supported === true;
  } catch {
    // no EIP-5792 at all
    return false;
  }
}

/** For useCanBatch and the transactions: one answer per wallet connection and account. */
export const canBatchQuery = (connector: Connector | undefined, address: Address | undefined) => ({
  queryKey: ["wallet-can-batch", connector?.uid, address?.toLowerCase()],
  queryFn: () => readCanBatch(connector!, address!),
  staleTime: 5 * 60_000,
});

export function walletCanBatch(): Promise<boolean> {
  const { address, connector } = getAccount(wagmiConfig);
  if (!address || !connector) return Promise.resolve(false);
  return getQueryClient().fetchQuery(canBatchQuery(connector, address));
}

/**
 * Whether the connected account signs FiRM's EIP-712 permits with its own key,
 * as the markets verify them (ecrecover): an EOA, EIP-7702-delegated or not. A
 * Safe can't (see useMultisig's canSignPermits).
 */
export async function accountCanSignPermits(): Promise<boolean> {
  const { address, connector } = getAccount(wagmiConfig);
  if (!address || isSafeConnector(connector)) return false;
  const [safe, code] = await Promise.all([fetchSafeAccount(address), getBytecode(wagmiConfig, { address })]);
  return !safe && (!code || code === "0x" || !!delegationOf(code));
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

/** The approvals the steps need, as calls: at most one per token and spender, for what all the calls after it pull. */
async function resolveApprovals(steps: TxStep[], owner: Address, inOneTx: boolean): Promise<(TxCall | TxDeferred)[]> {
  const keyOf = ({ token, spender }: TxApproval["approve"]) => `${token}:${spender}`.toLowerCase();
  const totals = new Map<string, TxApproval["approve"]>();
  for (const step of steps) {
    if (!("approve" in step)) continue;
    const key = keyOf(step.approve);
    totals.set(key, { ...step.approve, amount: (totals.get(key)?.amount ?? 0n) + step.approve.amount });
  }
  const allowances = new Map(
    await Promise.all(
      [...totals].map(async ([key, { token, spender, amount }]) => {
        // e.g. an optional deposit left at 0: nothing to pull
        if (amount === 0n) return [key, 0n] as const;
        const allowance = await readContract(wagmiConfig, {
          address: token,
          abi: ERC20_ABI,
          functionName: "allowance",
          args: [owner, spender],
        });
        return [key, allowance] as const;
      }),
    ),
  );

  const calls: (TxCall | TxDeferred)[] = [];
  for (const step of steps) {
    if (!("approve" in step)) {
      calls.push(step);
      continue;
    }
    const key = keyOf(step.approve);
    const total = totals.get(key);
    // the first one stands for them all
    if (!total) continue;
    totals.delete(key);
    const allowance = allowances.get(key) ?? 0n;
    if (total.amount === 0n || allowance >= total.amount) continue;
    if (inOneTx) {
      // in the same transaction as what it's for: the exact amount, so nothing stays
      // approved after it. USDT-like tokens take a new allowance only from zero
      if (allowance > 0n) calls.push(approveCall(total.token, total.spender, 0n));
      calls.push(approveCall(total.token, total.spender, total.amount));
    } else {
      // a transaction of its own, signed once for the next times too
      calls.push(approveCall(total.token, total.spender, maxUint256));
    }
  }
  return calls;
}

/**
 * The Safe now has it in its queue: followed until its owners execute it (SafeTxs
 * reports how it went). `expiresAt` (ms): when it's to be executed by, e.g. its
 * swap quotes expiring, which SafeTxs counts down to.
 */
function followSafe(hash: Hash, safe: Address, threshold?: number, expiresAt?: number): Promise<Hash> {
  const key = trackSafeTx({ hash, safe, label: currentTxLabel() ?? "Transaction", expiresAt });
  emitSafeProposal({ key, safe, hash, threshold, expiresAt });
  return waitForSafeTx(key);
}

// A sent transaction's receipt is also asked for this often, besides viem's wait:
// that one asks only once the RPC's block number moves, and the wallet's can lag
// (MetaMask looks for new blocks every 20s and answers eth_blockNumber from there,
// which left the step after a transaction, e.g. a leverage's permit after its
// approval, waiting up to ~25s more).
// Asked through the wallet, a receipt from a newer block also moves MetaMask's view
// up to it, so the next transaction it estimates sees this one
const RECEIPT_POLL_MS = 2_000;

/** `hash`'s receipt, once the RPC has one; never settles once `signal` aborts. */
function pollReceipt(hash: Hash, signal: AbortSignal) {
  return new Promise<Awaited<ReturnType<typeof getTransactionReceipt>>>((resolve) => {
    const ask = async () => {
      const receipt = await getTransactionReceipt(wagmiConfig, { hash }).catch(() => undefined);
      if (signal.aborted) return;
      if (receipt) resolve(receipt);
      else setTimeout(ask, RECEIPT_POLL_MS);
    };
    void ask();
  });
}

/**
 * A transaction the account sent, to its receipt. `maybeSafe`: the RPC couldn't
 * tell whether the account is a Safe as it was sent, and a Safe's hash never gets
 * a receipt, so it's asked again when none comes.
 */
async function confirmTx(hash: Hash, account: Address, maybeSafe: boolean): Promise<Hash> {
  emitTxHash(hash);
  let replacement: "cancelled" | "replaced" | undefined;
  const polling = new AbortController();
  try {
    const waited = waitForTransactionReceipt(wagmiConfig, {
      hash,
      ...(maybeSafe ? { timeout: 60_000 } : {}),
      // changed in the wallet: a sped-up one is the same call, the others aren't
      onReplaced: ({ reason }) => {
        if (reason !== "repriced") replacement = reason;
      },
    });
    // it goes on after a receipt polled first, its outcome of no use by then
    waited.catch(() => {});
    let receipt = await Promise.race([waited, pollReceipt(hash, polling.signal)]);
    // a reverted one: the wait says why
    if (receipt.status !== "success") receipt = await waited;
    if (replacement) throw new Error(replacement === "cancelled" ? "Cancelled in your wallet" : "Replaced in your wallet by another transaction");
    if (receipt.status !== "success") throw new Error("Transaction reverted");
    // a Safe the RPC couldn't tell, executed at once: its execution can fail without the tx reverting
    if (safeExecutionStatus(receipt.logs, account) === "failed") throw new SafeTxError("failed", receipt.transactionHash);
    return receipt.transactionHash;
  } catch (err) {
    if (maybeSafe && err instanceof WaitForTransactionReceiptTimeoutError) {
      const safe = await fetchSafeAccount(account).catch(() => undefined);
      if (safe) return followSafe(hash, account, safe.threshold);
      // not a Safe after all, its receipt just slow; or still unknown, asked again in a minute
      return confirmTx(hash, account, safe === undefined);
    }
    throw err;
  } finally {
    polling.abort();
  }
}

/** A batch the wallet ran as one transaction, to its receipt; `maybeSafe` as for confirmTx, `expiresAt` as for followSafe. */
async function confirmBatch(id: string, account: Address, maybeSafe: boolean, expiresAt?: number): Promise<Hash> {
  let status: Awaited<ReturnType<typeof waitForCallsStatus>>;
  try {
    status = await waitForCallsStatus(wagmiConfig, { id, timeout: maybeSafe ? 60_000 : 10 * 60_000 });
  } catch (err) {
    if (maybeSafe && err instanceof WaitForCallsStatusTimeoutError) {
      const safe = await fetchSafeAccount(account).catch(() => undefined);
      // a Safe's batch id is its safeTxHash
      if (safe) return followSafe(id as Hash, account, safe.threshold, expiresAt);
      return confirmBatch(id, account, safe === undefined, expiresAt);
    }
    throw err;
  }
  const hash = status.receipts?.[status.receipts.length - 1]?.transactionHash;
  if (hash) emitTxHash(hash);
  if (status.status !== "success") throw new Error("Transaction reverted");
  // the same, when the wallet's receipts carry their logs
  if (status.receipts?.some((receipt) => safeExecutionStatus(receipt.logs, account) === "failed")) {
    throw new SafeTxError("failed", hash);
  }
  return hash ?? (id as Hash);
}

/**
 * Sends the steps, in order, as the connected account: approvals and all in one
 * batch when the wallet can, otherwise one transaction after another, each
 * confirmed before the next. Resolves with the transaction that ran the last call
 * (for a Safe, once its owners have executed it).
 *
 * `batchOnly`: the calls only work together (e.g. a Safe's leverage loop), so
 * they're never sent one by one; the message says why when the wallet can't batch.
 * `expiresAt` (ms): when the batch's swap quotes expire, for a Safe's owners to
 * execute it before.
 */
export async function sendTxCalls(
  steps: TxStep[],
  { batchOnly, expiresAt }: { batchOnly?: string; expiresAt?: number } = {},
): Promise<Hash> {
  const { address: account, connector } = getAccount(wagmiConfig);
  if (!account) throw new Error("Wallet not connected");

  const [canBatch, safe] = await Promise.all([
    walletCanBatch(),
    // undefined: the RPC couldn't tell
    fetchSafeAccount(account).catch(() => undefined),
  ]);
  const actions = steps.filter((step) => !("approve" in step)).length;
  if (batchOnly && actions > 1 && !canBatch) throw new Error(batchOnly);

  const calls = await resolveApprovals(steps, account, canBatch);
  if (!calls.length) throw new Error("Nothing to send");
  // a connection for Safes is one, deployed or not
  const isSafe = !!safe || isSafeConnector(connector);
  const threshold = safe?.threshold;

  const build = async (step: TxCall | TxDeferred) => ("deferred" in step ? step.deferred() : step);

  if (calls.length > 1 && canBatch) {
    const built: TxCall[] = [];
    for (const step of calls) built.push(await build(step));
    const { id } = await sendCalls(wagmiConfig, {
      calls: built.map(({ to, data, value }) => ({ to, data, value })),
      forceAtomic: true,
    });
    if (!isSafe) emitBatchSent();
    // a Safe's batch id is its safeTxHash
    return isSafe
      ? followSafe(id as Hash, account, threshold, expiresAt)
      : confirmBatch(id, account, safe === undefined, expiresAt);
  }

  let last: Hash | undefined;
  for (const step of calls) {
    const call = await build(step);
    const hash = call.write
      ? await writeContract(wagmiConfig, {
          address: call.to,
          abi: call.write.abi,
          functionName: call.write.functionName,
          args: call.write.args,
          value: call.value,
        } as never)
      : await sendTransaction(wagmiConfig, { to: call.to, data: call.data, value: call.value });
    last = isSafe ? await followSafe(hash, account, threshold) : await confirmTx(hash, account, safe === undefined);
  }
  return last!;
}
