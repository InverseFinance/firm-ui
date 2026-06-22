import type { Hash } from "viem";

// Lightweight one-listener pub/sub so a transaction can surface its hash the
// moment it's submitted (before the receipt is confirmed). useFirmAction sets a
// listener around each run so its toast can show an Etherscan link while pending.
type Listener = (hash: Hash) => void;

let current: Listener | null = null;

/** Register (or clear with null) the listener for the next submitted tx hash. */
export function onTxHash(listener: Listener | null) {
  current = listener;
}

/** Called by tx helpers right after a tx is submitted. */
export function emitTxHash(hash: Hash) {
  current?.(hash);
}
