// Safe multisigs, as accounts that send FiRM transactions.
//
// A Safe doesn't send its transactions right away: what its wallet returns, as a
// Safe App in Safe{Wallet} or over WalletConnect, is the hash of a Safe
// transaction (safeTxHash). It goes on-chain once its owners have signed it and
// one of them executes it, under another hash, so no receipt ever comes for the
// safeTxHash itself. A Safe's transactions are followed on the chain instead: the
// Safe's nonce moves when it executes anything, and its event says what. The
// Safe Transaction Service only adds the signatures: without it they can still
// be watched to their end. Ported from monolith-ui's lib/safe.ts.
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BaseError,
  ContractFunctionRevertedError,
  ContractFunctionZeroDataError,
  getAddress,
  isAddress,
  numberToHex,
  toEventSelector,
  type Address,
  type Hash,
  type Hex,
} from "viem";
import { getPublicClient, getTransaction, getTransactionReceipt, readContract, readContracts } from "@wagmi/core";
import { wagmiConfig } from "@/lib/wagmi";
import { getQueryClient } from "@/lib/query-client";

// FiRM is on mainnet: Safe{Wallet}'s short name for it (its links say "eth:0x…"),
// and the Safe Transaction Service, public and keyless (5,000 requests per
// window without a key, hence the sparing polls in SafeTxs)
const SAFE_CHAIN = { id: 1, shortName: "eth", txService: "https://api.safe.global/tx-service/eth" } as const;

const SAFE_ABI = [
  { type: "function", name: "getThreshold", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "nonce", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "domainSeparator", stateMutability: "view", inputs: [], outputs: [{ type: "bytes32" }] },
] as const;

/** A Safe: the signatures it takes to execute one of its transactions. */
export type SafeAccount = { threshold: number };

// the account's contract answered, if only with nothing (an EOA) or a revert: not the RPC failing
const isContractAnswer = (error: unknown) =>
  error instanceof BaseError &&
  !!error.walk((e) => e instanceof ContractFunctionZeroDataError || e instanceof ContractFunctionRevertedError);

/**
 * The Safe at `address`, or null for any other account (an EOA has no code to
 * answer, another contract no getThreshold). Throws when the RPC doesn't answer:
 * unknown, so it isn't kept as "not a Safe" for a later transaction.
 */
async function getSafeAccount(address: Address): Promise<SafeAccount | null> {
  const [threshold, nonce] = await readContracts(wagmiConfig, {
    allowFailure: true,
    contracts: [
      { address, abi: SAFE_ABI, functionName: "getThreshold" },
      { address, abi: SAFE_ABI, functionName: "nonce" },
    ],
  });
  if (threshold.status === "success" && nonce.status === "success") return { threshold: Number(threshold.result) };
  const error = threshold.error ?? nonce.error;
  if (!isContractAnswer(error)) throw error;
  return null;
}

const safeAccountQuery = (address: Address | undefined) => ({
  queryKey: ["safe-account", address?.toLowerCase()],
  queryFn: () => getSafeAccount(address as Address),
  staleTime: 10 * 60_000,
  retry: 1,
});

/** Whether the connected account is a Safe, read ahead so its transactions are followed as such. */
export function useSafeAccount(address: Address | undefined): { safe: SafeAccount | null; isLoading: boolean } {
  const { data, isLoading } = useQuery({ ...safeAccountQuery(address), enabled: !!address });
  return { safe: data ?? null, isLoading };
}

/** The same, for a transaction about to be sent: from the hook's cache, or read now. */
export const fetchSafeAccount = (address: Address) => getQueryClient().fetchQuery(safeAccountQuery(address));

const safeId = (safe: Address) => `${SAFE_CHAIN.shortName}:${safe}`;

export const getSafeTxUrl = (safe: Address, safeTxHash: Hash) =>
  `https://app.safe.global/transactions/tx?safe=${safeId(safe)}&id=multisig_${safe}_${safeTxHash}`;

export const getSafeQueueUrl = (safe: Address) => `https://app.safe.global/transactions/queue?safe=${safeId(safe)}`;

export const getSafeHistoryUrl = (safe: Address) => `https://app.safe.global/transactions/history?safe=${safeId(safe)}`;

/** The app at `appUrl` opened in Safe{Wallet} as a Safe App for the Safe: a custom one, which it asks to confirm. */
export const getSafeAppUrl = (safe: Address, appUrl: string) =>
  `https://app.safe.global/apps/open?safe=${safeId(safe)}&appUrl=${encodeURIComponent(appUrl)}`;

// ---------------------------------------------------------------------------
// Messages
// ---------------------------------------------------------------------------
//
// A message a Safe signs (personal_sign): Safe{Wallet} has each owner sign the
// Safe's hash of it (getSafeMessageHash, lib/safe-message) and keeps their
// signatures in the Safe Transaction Service as they come, then answers the app
// with the Safe's signature once enough owners signed (its threshold, as for its
// transactions), while its window stays open; closed before, the app's request is
// rejected. Unless the Safe is set to sign on-chain ("Always use on-chain
// signatures"): a transaction then, and an empty signature for the app.

/** An owner's signature of a message to a Safe (getSafeMessageHash). */
export type SafeOwnerSignature = { owner: Address; signature: Hex };

const SAFE_MESSAGE_POLL_MS = 3_000;
// how long an owner's signature is waited for
const SAFE_MESSAGE_WAIT_MS = 10 * 60_000;

/** The Safe's EIP-712 domain separator, which the hashes of its messages are made from. */
export const getSafeDomainSeparator = (safe: Address) =>
  readContract(wagmiConfig, { address: safe, abi: SAFE_ABI, functionName: "domainSeparator" });

/**
 * An owner's signature of a message to a Safe, by its hash (getSafeMessageHash),
 * once one of its owners signed it in Safe{Wallet}, from the Safe Transaction
 * Service: undefined while there's none, or only a contract owner's (an owner
 * that's itself a Safe, which /api/feedback doesn't check). Throws when the
 * service doesn't answer.
 */
export async function getSafeOwnerSignature(safeMessageHash: Hex): Promise<SafeOwnerSignature | undefined> {
  const res = await fetch(`${SAFE_CHAIN.txService}/api/v1/messages/${safeMessageHash}/`);
  // not signed by any owner yet
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Safe Transaction Service responded ${res.status}`);
  const data = await res.json();
  const confirmations: { owner?: unknown; signature?: unknown; signatureType?: unknown }[] = Array.isArray(
    data?.confirmations,
  )
    ? data.confirmations
    : [];
  // an owner's key's signature, or its eth_sign
  const confirmation = confirmations.find(
    (c) =>
      typeof c?.owner === "string" &&
      isAddress(c.owner, { strict: false }) &&
      typeof c.signature === "string" &&
      /^0x[0-9a-f]{130}$/i.test(c.signature) &&
      (c.signatureType === "EOA" || c.signatureType === "ETH_SIGN"),
  );
  return confirmation && { owner: getAddress(confirmation.owner as string), signature: confirmation.signature as Hex };
}

/**
 * The same as soon as there's one, asked every few seconds: undefined once
 * `signal` aborts or after SAFE_MESSAGE_WAIT_MS. The service failing is asked again.
 */
export const waitForSafeOwnerSignature = (safeMessageHash: Hex, signal: AbortSignal) =>
  new Promise<SafeOwnerSignature | undefined>((resolve) => {
    const giveUpAt = Date.now() + SAFE_MESSAGE_WAIT_MS;
    const check = async () => {
      const found = signal.aborted ? undefined : await getSafeOwnerSignature(safeMessageHash).catch(() => undefined);
      if (found || signal.aborted || Date.now() > giveUpAt) return resolve(found);
      setTimeout(check, SAFE_MESSAGE_POLL_MS);
    };
    void check();
  });

// ---------------------------------------------------------------------------
// Tracked Safe transactions
// ---------------------------------------------------------------------------

export type SafeTxStatus =
  // sent, not on the service yet
  | "proposed"
  | "awaiting_confirmations"
  | "awaiting_execution"
  // its execution sent, not mined yet: known only when the wallet returned the
  // executing tx's hash (Safe{Wallet} over WalletConnect executing at once). An
  // owner executing it from their own Safe{Wallet} shows nowhere until it's mined
  | "executing"
  | "success"
  | "failed"
  // its nonce went to another Safe tx, e.g. its rejection, or it was deleted from
  // the queue: it can't be executed anymore
  | "replaced"
  // what became of it can't be told from here: the Safe executed something and no
  // event says it was this tx, whose nonce isn't known (the service not answering,
  // or a hash it doesn't know), or the tx executing it is gone
  | "unknown";

export type SafeTx = {
  /** `${chainId}:${hash}` */
  key: string;
  /** what the wallet returned: the safeTxHash, or the executing tx's hash when the
   *  Safe executed it at once (Safe{Wallet} over WalletConnect does that for a
   *  Safe it can execute alone) */
  hash: Hash;
  safe: Address;
  chainId: number;
  label: string;
  submittedAt: number;
  status: SafeTxStatus;
  confirmations?: number;
  confirmationsRequired?: number;
  nonce?: number;
  /** the tx that executed it */
  txHash?: Hash;
  /** the Safe's nonce at the last check */
  safeNonce?: number;
  /** when the Safe's nonce was first seen past this unexecuted tx's (without its
   *  nonce: when it moved at all): replaced, or executed and its event not found yet */
  nonceUsedAt?: number;
  /** when the service, or the chain for the tx executing it, stopped knowing it after it did */
  missingSince?: number;
  /** ms: when its owners are to execute it by, its swap quotes expiring then */
  expiresAt?: number;
};

const SETTLED: SafeTxStatus[] = ["success", "failed", "replaced", "unknown"];
export const isSettledSafeTx = (tx: SafeTx) => SETTLED.includes(tx.status);

// kept across reloads, as a multisig's transaction can wait for its signatures for days
const STORAGE_KEY = "firm:safe-txs";
const MAX_AGE_MS = 30 * 24 * 3600_000;
const NONE: SafeTx[] = [];

function loadSafeTxs(): SafeTx[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved)
      ? saved.filter((tx: SafeTx) => !isSettledSafeTx(tx) && Date.now() - tx.submittedAt < MAX_AGE_MS)
      : NONE;
  } catch {
    // on the server, or storage blocked
    return NONE;
  }
}

let safeTxs: SafeTx[] | null = null;
const listeners = new Set<() => void>();

export const getSafeTxs = (): SafeTx[] => (safeTxs ??= typeof window === "undefined" ? NONE : loadSafeTxs());

function setSafeTxs(next: SafeTx[]) {
  safeTxs = next;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next.filter((tx) => !isSettledSafeTx(tx))));
  } catch {
    // private window, blocked storage: followed until the page closes
  }
  listeners.forEach((listener) => listener());
}

/** Called on every change, settled ones included, before the watcher drops them. */
export function subscribeSafeTxs(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useSafeTxs = () => useSyncExternalStore(subscribeSafeTxs, getSafeTxs, () => NONE);

export function trackSafeTx(tx: Pick<SafeTx, "hash" | "safe" | "label" | "expiresAt">): string {
  const key = `${SAFE_CHAIN.id}:${tx.hash.toLowerCase()}`;
  if (!getSafeTxs().some((x) => x.key === key)) {
    setSafeTxs([...getSafeTxs(), { ...tx, chainId: SAFE_CHAIN.id, key, status: "proposed", submittedAt: Date.now() }]);
  }
  return key;
}

export function updateSafeTx(key: string, update: Partial<SafeTx>) {
  setSafeTxs(getSafeTxs().map((tx) => (tx.key === key ? { ...tx, ...update } : tx)));
}

/** Stops following it (settled, or dismissed by the user). */
export function removeSafeTx(key: string) {
  setSafeTxs(getSafeTxs().filter((tx) => tx.key !== key));
}

/** How a followed Safe transaction ended when it didn't execute successfully. */
export class SafeTxError extends Error {
  constructor(
    readonly status: SafeTxStatus | "dismissed",
    readonly txHash?: Hash,
  ) {
    super(
      status === "failed"
        ? "Executed by the Safe, but it reverted"
        : status === "replaced"
          ? "No longer in the Safe's queue"
          : status === "dismissed"
            ? "No longer followed here"
            : "Its outcome can't be told from here",
    );
    this.name = "SafeTxError";
  }
}

/**
 * Resolves with the transaction that executed a followed Safe transaction, once
 * its owners have; rejects with a SafeTxError when it fails, is replaced, can't be
 * told or stops being followed. SafeTxs does the watching (and the reporting).
 */
export function waitForSafeTx(key: string): Promise<Hash> {
  return new Promise((resolve, reject) => {
    let unsubscribe = () => {};
    const check = () => {
      const tx = getSafeTxs().find((x) => x.key === key);
      if (tx && !isSettledSafeTx(tx)) return;
      unsubscribe();
      if (tx?.status === "success") resolve(tx.txHash ?? tx.hash);
      else reject(new SafeTxError(tx?.status ?? "dismissed", tx?.txHash));
    };
    unsubscribe = subscribeSafeTxs(check);
    check();
  });
}

// how long the Safe's nonce can be past an unexecuted tx's before it counts as
// replaced: its event can take a few blocks to show on an RPC node. The same for a
// tx the service stops knowing
const NONCE_GRACE_MS = 90_000;

// the Safe's events for its txs once executed; their txHash is indexed from Safe 1.4, in the data before
const EXECUTION_SUCCESS = toEventSelector("ExecutionSuccess(bytes32,uint256)");
const EXECUTION_FAILURE = toEventSelector("ExecutionFailure(bytes32,uint256)");
const BLOCK_TIME_MS = 12_000;
// how long before it was tracked that event is looked for: from the wallet's signature to its answer
const EXECUTION_MARGIN_BLOCKS = 64n;
// the widest log query sent
const LOG_RANGE_BLOCKS = 10_000n;

/**
 * How a Safe's execution in a transaction went, from its event in the logs: a Safe
 * below 1.3, or one given a safeTxGas or a gas price, executes a failing tx without
 * reverting, its receipt a success all the same. Undefined when the Safe executed
 * nothing there.
 */
export function safeExecutionStatus(
  logs: readonly { address: string; topics: readonly string[] }[] | undefined,
  safe: Address,
): "success" | "failed" | undefined {
  // the last one: a Safe tx executed inside it logs its event first
  const event = logs?.findLast((log) => {
    const topic = log.topics[0]?.toLowerCase();
    return log.address.toLowerCase() === safe.toLowerCase() && (topic === EXECUTION_SUCCESS || topic === EXECUTION_FAILURE);
  });
  if (!event) return undefined;
  return event.topics[0]?.toLowerCase() === EXECUTION_SUCCESS ? "success" : "failed";
}

// how a Safe tx went and the tx that executed it, from the Safe's event for it since it was sent
async function findExecution(tx: SafeTx): Promise<Partial<SafeTx> | undefined> {
  const client = getPublicClient(wagmiConfig);
  const latest = await client.getBlockNumber();
  const blocksSinceSent = BigInt(Math.ceil((Date.now() - tx.submittedAt) / BLOCK_TIME_MS)) + EXECUTION_MARGIN_BLOCKS;
  const earliest = latest > blocksSinceSent ? latest - blocksSinceSent : 0n;
  const hash = tx.hash.toLowerCase();

  // the latest blocks first: it's most likely just executed
  for (let to = latest; to >= earliest; to -= LOG_RANGE_BLOCKS) {
    const from = to - earliest >= LOG_RANGE_BLOCKS ? to - LOG_RANGE_BLOCKS + 1n : earliest;
    const logs = await client.request({
      method: "eth_getLogs",
      params: [
        {
          address: tx.safe,
          fromBlock: numberToHex(from),
          toBlock: to === latest ? "latest" : numberToHex(to),
          topics: [[EXECUTION_SUCCESS, EXECUTION_FAILURE]],
        },
      ],
    });
    const log = logs.find((x) => x.topics[1]?.toLowerCase() === hash || x.data.slice(0, 66).toLowerCase() === hash);
    if (log) {
      return { status: log.topics[0] === EXECUTION_SUCCESS ? "success" : "failed", txHash: log.transactionHash ?? undefined };
    }
  }
  return undefined;
}

/**
 * Where a followed Safe tx is at according to the chain, which needs nothing but
 * its hash: the fields to update. The Safe's nonce is the one read of a regular
 * check, its events are read only when it moved.
 */
export async function pollSafeTxOnChain(tx: SafeTx): Promise<Partial<SafeTx>> {
  const update: Partial<SafeTx> = {};

  // not known as a Safe tx: maybe the tx executing it (see SafeTx's hash), pending or mined
  if (tx.nonce === undefined) {
    const hash = tx.txHash ?? tx.hash;
    const [receipt, sent] = await Promise.all([
      getTransactionReceipt(wagmiConfig, { hash }).catch(() => undefined),
      getTransaction(wagmiConfig, { hash }).catch(() => undefined),
    ]);
    if (receipt) {
      // the Safe's event over the receipt's status, a success for a failed execution too
      const status = safeExecutionStatus(receipt.logs, tx.safe) ?? (receipt.status === "success" ? "success" : "failed");
      return { status, txHash: receipt.transactionHash };
    }
    if (sent) Object.assign(update, { status: "executing", txHash: sent.hash, missingSince: undefined });
    // dropped, or replaced in the owner's wallet (sped up...): its hash is the only one known
    else if (tx.status === "executing") update.missingSince = tx.missingSince ?? Date.now();
  }

  const safeNonce = Number(await readContract(wagmiConfig, { address: tx.safe, abi: SAFE_ABI, functionName: "nonce" }));
  const isFirstCheck = tx.safeNonce === undefined;
  const isPast =
    tx.nonce !== undefined
      ? safeNonce > tx.nonce
      : tx.nonceUsedAt !== undefined || (!isFirstCheck && safeNonce !== tx.safeNonce);

  update.safeNonce = safeNonce;
  // on the first check too: it may be executed already, as a Safe its owner executes alone is
  if (isFirstCheck || isPast) {
    const execution = await findExecution(tx);
    if (execution) return { ...update, ...execution };
  }
  if (update.missingSince && Date.now() - update.missingSince > NONCE_GRACE_MS) return { ...update, status: "unknown" };
  if (!isPast) return { ...update, nonceUsedAt: undefined };
  const nonceUsedAt = tx.nonceUsedAt ?? Date.now();
  if (Date.now() - nonceUsedAt <= NONCE_GRACE_MS) return { ...update, nonceUsedAt };
  return { ...update, nonceUsedAt, status: tx.nonce !== undefined ? "replaced" : "unknown" };
}

/** Where a followed Safe tx is at according to the Safe Transaction Service, for its signatures and nonce. */
export async function pollSafeTxOnService(tx: SafeTx): Promise<Partial<SafeTx>> {
  const res = await fetch(`${SAFE_CHAIN.txService}/api/v2/multisig-transactions/${tx.hash}/`);

  if (res.status === 404) {
    // not indexed yet, or the tx executing it (see SafeTx's hash)
    if (tx.nonce === undefined) return {};
    // known before: deleted from the queue
    const missingSince = tx.missingSince ?? Date.now();
    return Date.now() - missingSince > NONCE_GRACE_MS ? { missingSince, status: "replaced" } : { missingSince };
  }
  if (!res.ok) throw new Error(`Safe Transaction Service responded ${res.status}`);

  const data = await res.json();
  const update: Partial<SafeTx> = {
    confirmations: data.confirmations?.length ?? 0,
    confirmationsRequired: data.confirmationsRequired,
    nonce: Number(data.nonce),
    missingSince: undefined,
  };
  if (data.isExecuted) {
    return { ...update, status: data.isSuccessful ? "success" : "failed", txHash: data.transactionHash ?? undefined };
  }
  return {
    ...update,
    status:
      (update.confirmations ?? 0) >= (update.confirmationsRequired ?? 1) ? "awaiting_execution" : "awaiting_confirmations",
  };
}
