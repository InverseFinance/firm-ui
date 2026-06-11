"use client";

import { useState, useCallback } from "react";
import { toast } from "sonner";
import type { Hash } from "viem";

function parseTxError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/user rejected|denied|rejected the request|4001/i.test(msg)) return "Transaction rejected";
  const revert = msg.match(/reason="([^"]+)"|reverted with reason string '([^']+)'/);
  if (revert) return revert[1] || revert[2] || "Transaction reverted";
  if (msg.length > 160) return msg.slice(0, 157) + "…";
  return msg;
}

const ETHERSCAN = "https://etherscan.io/tx/";

/**
 * Wraps a FiRM transaction with optimistic toasts (pending → success/error),
 * loading state, and an onDone callback to refresh data.
 */
export function useFirmAction(onDone?: () => void) {
  const [isPending, setPending] = useState(false);

  const run = useCallback(
    async (label: string, action: () => Promise<Hash>) => {
      setPending(true);
      const toastId = toast.loading(`${label}…`, {
        description: "Confirm in your wallet, then wait for the transaction.",
      });
      try {
        const hash = await action();
        toast.success(`${label} confirmed`, {
          id: toastId,
          description: "Transaction included on-chain.",
          action: {
            label: "View",
            onClick: () => window.open(`${ETHERSCAN}${hash}`, "_blank"),
          },
        });
        onDone?.();
        return hash;
      } catch (err) {
        toast.error(`${label} failed`, { id: toastId, description: parseTxError(err) });
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [onDone],
  );

  return { run, isPending };
}
