import type { Address, Hash } from "viem";

// Lightweight one-listener pub/sub so a transaction can tell the action running
// it how it's going before it's confirmed: its hash the moment it's submitted (for
// the pending toast's Etherscan link), or its handing over to a Safe, whose owners
// execute it later. useFirmAction sets the listener around each run.

/** A transaction a Safe now has in its queue, followed by SafeTxs. */
export type SafeProposal = {
  /** its key in lib/safe's store */
  key: string;
  safe: Address;
  /** the safeTxHash (or the executing tx's hash, see SafeTx) */
  hash: Hash;
  /** signatures it needs, when the Safe could be read */
  threshold?: number;
  /** ms: when it's to be executed by, its swap quotes expiring then */
  expiresAt?: number;
};

type TxListener = {
  /** what the transaction does, e.g. "Deposit": what a Safe's queued transaction is followed as */
  label: string;
  onHash?: (hash: Hash) => void;
  /** a batch the wallet has taken, before its transaction's hash is known (once it's confirmed) */
  onBatchSent?: () => void;
  onSafeProposal?: (proposal: SafeProposal) => void;
};

let current: TxListener | null = null;

/** Register (or clear with null) the listener for the transactions the next action sends. */
export function setTxListener(listener: TxListener | null) {
  current = listener;
}

/** The running action's label, for the transactions it sends. */
export const currentTxLabel = () => current?.label;

/** Called by tx helpers right after a tx is submitted. */
export function emitTxHash(hash: Hash) {
  current?.onHash?.(hash);
}

/** Called once the wallet has taken a batch (not a Safe's, which proposes it instead). */
export function emitBatchSent() {
  current?.onBatchSent?.();
}

/** Called once a Safe has the transaction in its queue. */
export function emitSafeProposal(proposal: SafeProposal) {
  current?.onSafeProposal?.(proposal);
}
