"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { Hash } from "viem";
import { onTxHash } from "@/lib/tx-events";
import { ONCHAIN_MARKETS_KEY } from "@/hooks/use-markets";
import { readCollateralUnits, recordCollateralChange } from "@/lib/tvl-delta";
import type { FirmMarket } from "@/types/firm";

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
 *
 * Every confirmed transaction re-reads borrow capacity from the chain, so the
 * market's liquidity and available-to-borrow numbers reflect what just happened
 * instead of waiting for the API to catch up.
 *
 * Pass `market` for anything that moves collateral (deposit, withdraw, leverage,
 * zap, exit) and the resulting TVL change is recorded for the TVL overlay too.
 */
export function useFirmAction(onDone?: () => void, opts?: { market?: FirmMarket }) {
  const [isPending, setPending] = useState(false);
  const queryClient = useQueryClient();

  // held in a ref so `run` stays stable across the market object's re-merges
  const marketRef = useRef(opts?.market);
  useEffect(() => {
    marketRef.current = opts?.market;
  });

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

      // Dispatch the "before" read now, without awaiting it — it resolves while
      // the user is still confirming in their wallet, so the wallet prompt isn't
      // delayed and the reading is still from a pre-transaction block.
      const market = marketRef.current;
      const unitsBefore = market ? readCollateralUnits(market) : null;

      try {
        const hash = await action();
        toast.success(`${label} confirmed`, {
          id: toastId,
          description: "Transaction included on-chain.",
          action: viewTx(hash),
        });
        onDone?.();
        // borrow capacity just moved — re-read it rather than trust the API
        queryClient.invalidateQueries({ queryKey: ONCHAIN_MARKETS_KEY });
        if (market && unitsBefore) {
          void unitsBefore.then((before) => recordCollateralChange(market, hash, before));
        }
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
    [onDone, queryClient],
  );

  return { run, isPending };
}
