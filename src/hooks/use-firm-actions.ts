"use client";

import { useState, useCallback } from "react";
import { toast } from "sonner";
import type { Hash } from "viem";
import { onTxHash } from "@/lib/tx-events";

function parseTxError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/user rejected|denied|rejected the request|4001/i.test(msg)) return "Transaction rejected";
  const revert = msg.match(/reason="([^"]+)"|reverted with reason string '([^']+)'/);
  if (revert) return revert[1] || revert[2] || "Transaction reverted";
  if (msg.length > 160) return msg.slice(0, 157) + "…";
  return msg;
}

const ETHERSCAN = "https://etherscan.io/tx/";

const viewTx = (hash: Hash) => ({
  label: "View on Etherscan",
  onClick: () => window.open(`${ETHERSCAN}${hash}`, "_blank"),
});

/**
 * Wraps a FiRM transaction with optimistic toasts (pending → success/error),
 * loading state, and an onDone callback to refresh data. Once the tx is
 * submitted, every toast (pending, success, failed) carries an Etherscan link.
 */
export function useFirmAction(onDone?: () => void) {
  const [isPending, setPending] = useState(false);

  const run = useCallback(
    async (label: string, action: () => Promise<Hash>) => {
      setPending(true);
      const toastId = toast.loading(`${label}…`, {
        description: "Confirm in your wallet, then wait for the transaction.",
      });

      // when the tx is submitted, upgrade the pending toast with the Etherscan link
      let submittedHash: Hash | undefined;
      onTxHash((hash) => {
        submittedHash = hash;
        toast.loading(`${label}…`, {
          id: toastId,
          description: "Submitted — waiting for confirmation.",
          action: viewTx(hash),
        });
      });

      try {
        const hash = await action();
        toast.success(`${label} confirmed`, {
          id: toastId,
          description: "Transaction included on-chain.",
          action: viewTx(hash),
        });
        onDone?.();
        return hash;
      } catch (err) {
        toast.error(`${label} failed`, {
          id: toastId,
          description: parseTxError(err),
          action: submittedHash ? viewTx(submittedHash) : undefined,
        });
        return undefined;
      } finally {
        onTxHash(null);
        setPending(false);
      }
    },
    [onDone],
  );

  return { run, isPending };
}
