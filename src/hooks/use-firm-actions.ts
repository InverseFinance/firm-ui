"use client";

import { useState, useCallback, useRef, useEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import type { Hash } from "viem";
import { setTxListener } from "@/lib/tx-events";
import { getSafeTxUrl, SafeTxError, useSafeAccount } from "@/lib/safe";
import { isSafeConnector } from "@/lib/tx-send";
import { ONCHAIN_MARKETS_KEY } from "@/hooks/use-markets";
import { usePoaGate } from "@/lib/poa";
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
 *
 * A Safe's transaction is pending until its owners execute it: the run waits
 * (`waitingForSafe`), SafeTxs follows it meanwhile, across pages and reloads, and
 * reports how it went, so the run's own toasts stop once the Safe has it.
 *
 * Pass `needPoaFirst` for an action that enters a position (a deposit, a borrow, a
 * stake…): a wallet that hasn't signed the proof of agreement signs it first, as on
 * inverse-web (lib/poa). Declined, nothing is sent and the run returns undefined.
 */
export function useFirmAction(onDone?: () => void, opts?: { market?: FirmMarket }) {
  const [isPending, setPending] = useState(false);
  const [waitingForSafe, setWaitingForSafe] = useState(false);
  const queryClient = useQueryClient();
  const { address, connector } = useAccount();
  // read ahead, so the first toast already says where to sign
  const { safe } = useSafeAccount(address);
  const isSafe = !!safe || isSafeConnector(connector);
  const ensurePoa = usePoaGate();
  // a run while the agreement is checked or signed (e.g. a double click): dropped, or both would send
  const checkingPoa = useRef(false);

  // held in a ref so `run` stays stable across the market object's re-merges
  const marketRef = useRef(opts?.market);
  useEffect(() => {
    marketRef.current = opts?.market;
  });

  const run = useCallback(
    async (
      label: string,
      action: () => Promise<Hash>,
      // for a caller showing the transaction's progress itself (a steps modal), and whether the action
      // takes the wallet's proof of agreement first
      options?: {
        onSubmitted?: () => void;
        onSafeProposal?: () => void;
        onError?: (reason: string) => void;
        needPoaFirst?: boolean;
      },
    ) => {
      if (options?.needPoaFirst) {
        if (checkingPoa.current) return undefined;
        checkingPoa.current = true;
        try {
          // not signed: nothing sent, nothing to report
          if (!(await ensurePoa())) return undefined;
        } finally {
          checkingPoa.current = false;
        }
      }
      setPending(true);
      const toastId = toast.loading(`${label}…`, {
        description: isSafe
          ? "Review and sign it in Safe{Wallet} or the Safe app."
          : "Confirm in your wallet, then wait for the transaction.",
      });

      // when the tx is submitted, upgrade the pending toast with the Etherscan link
      let submittedHash: Hash | undefined;
      // handed to a Safe: its outcome is SafeTxs's to report
      let viaSafe = false;
      setTxListener({
        label,
        onHash: (hash) => {
          submittedHash = hash;
          options?.onSubmitted?.();
          toast.loading(`${label}…`, {
            id: toastId,
            description: "Submitted — waiting for confirmation.",
            action: viewTx(hash),
          });
        },
        // a batch's hash is only known once it's confirmed
        onBatchSent: () => {
          options?.onSubmitted?.();
          toast.loading(`${label}…`, { id: toastId, description: "Submitted — waiting for confirmation." });
        },
        onSafeProposal: ({ safe: safeAddress, hash, threshold, expiresAt }) => {
          viaSafe = true;
          setWaitingForSafe(true);
          options?.onSafeProposal?.();
          const goesThrough =
            threshold && threshold > 1
              ? `It goes through once ${threshold} owners have signed it and one executes it`
              : "It goes through once it's executed in your Safe";
          toast.info(`${label} sent to your Safe`, {
            id: toastId,
            // a batch with swaps is to be executed before its swap quotes expire
            description: expiresAt
              ? `${goesThrough}, before ${new Date(expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}: its swap quotes expire then.`
              : `${goesThrough}.`,
            action: { label: "View in Safe", onClick: () => window.open(getSafeTxUrl(safeAddress, hash), "_blank") },
            duration: expiresAt ? 20_000 : 10_000,
          });
        },
      });

      // Dispatch the "before" read now, without awaiting it — it resolves while
      // the user is still confirming in their wallet, so the wallet prompt isn't
      // delayed and the reading is still from a pre-transaction block.
      const market = marketRef.current;
      const unitsBefore = market ? readCollateralUnits(market) : null;

      try {
        const hash = await action();
        if (!viaSafe) {
          toast.success(`${label} confirmed`, {
            id: toastId,
            description: "Transaction included on-chain.",
            action: viewTx(hash),
          });
        }
        onDone?.();
        // borrow capacity just moved — re-read it rather than trust the API
        queryClient.invalidateQueries({ queryKey: ONCHAIN_MARKETS_KEY });
        // a Safe's "before" was read when it was proposed, maybe days ago
        if (market && unitsBefore && !viaSafe) {
          void unitsBefore.then((before) => recordCollateralChange(market, hash, before));
        }
        return hash;
      } catch (err) {
        options?.onError?.(parseTxError(err));
        if (!(viaSafe && err instanceof SafeTxError)) {
          toast.error(`${label} failed`, {
            id: toastId,
            description: parseTxError(err),
            action: submittedHash ? viewTx(submittedHash) : undefined,
          });
        }
        return undefined;
      } finally {
        setTxListener(null);
        setPending(false);
        setWaitingForSafe(false);
      }
    },
    [onDone, queryClient, isSafe, ensurePoa],
  );

  return { run, isPending, waitingForSafe };
}
