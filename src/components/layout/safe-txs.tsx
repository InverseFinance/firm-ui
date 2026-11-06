"use client";

import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowUpRight, ShieldCheck, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getSafeHistoryUrl,
  getSafeQueueUrl,
  getSafeTxs,
  getSafeTxUrl,
  isSettledSafeTx,
  pollSafeTxOnChain,
  pollSafeTxOnService,
  removeSafeTx,
  updateSafeTx,
  useSafeTxs,
  type SafeTx,
} from "@/lib/safe";

// the chain often, one call, as an execution counts once it shows there; less after half an hour
function chainPollInterval(tx: SafeTx) {
  // about a block, in a background tab (e.g. while it's executed in Safe{Wallet}'s):
  // the browser may throttle it further, and coming back checks at once
  if (document.hidden) return 12_000;
  return Date.now() - tx.submittedAt < 30 * 60_000 ? 4_000 : 15_000;
}

// the service, for the signatures alone, sparingly: its keyless limit is per
// window (lib/safe), and a multisig's transaction can wait for days
function servicePollInterval(tx: SafeTx) {
  const age = Date.now() - tx.submittedAt;
  const interval = age < 5 * 60_000 ? 15_000 : age < 30 * 60_000 ? 60_000 : 5 * 60_000;
  return document.hidden ? Math.max(interval, 2 * 60_000) : interval;
}

// after its failures in a row, e.g. its limit reached
const serviceRetryDelay = (failures: number) => Math.min(30_000 * 2 ** (failures - 1), 15 * 60_000);

// coming back to the app: the signatures just added elsewhere, if the service wasn't just asked
const SERVICE_MIN_INTERVAL_MS = 10_000;

// past this a check counts as failed, whatever became of it: a request can hang
// (e.g. on a phone, in a page suspended meanwhile) and it would be the last one
const POLL_TIMEOUT_MS = 60_000;

function withTimeout<T>(promise: Promise<T>) {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Timed out")), POLL_TIMEOUT_MS);
    promise.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

function statusText(tx: SafeTx) {
  if (tx.status === "awaiting_confirmations") {
    return `Awaiting signatures: ${tx.confirmations ?? 0} of ${tx.confirmationsRequired ?? "?"}`;
  }
  if (tx.status === "awaiting_execution") return "Signed: ready to execute";
  if (tx.status === "executing") return "Executing: waiting for its block";
  return "Waiting for your Safe";
}

const openTab = (url: string) => () => window.open(url, "_blank");

/** The time its owners have left to execute it, its swap data expiring then. */
function ExpiryCountdown({ expiresAt }: { expiresAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= expiresAt) clearInterval(timer);
    }, 1_000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  if (!left) {
    return (
      <p className="mt-1 text-xs text-destructive">
        Its swap quotes expired: executed now, it would revert, costing gas. Reject it in your Safe, then try again.
      </p>
    );
  }
  return (
    <p className={cn("mt-1 text-xs tabular-nums", left <= 120 ? "text-warning" : "text-muted-foreground")}>
      Execute within {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}: its swap quotes expire then
    </p>
  );
}

function SafeTxCard({ tx }: { tx: SafeTx }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-lg">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium">{tx.label}</p>
        <p className="text-xs text-muted-foreground">{statusText(tx)}</p>
        {/* once its execution is sent, its block decides */}
        {!!tx.expiresAt && tx.status !== "executing" && <ExpiryCountdown expiresAt={tx.expiresAt} />}
        <a
          // its own page once the service knows it as a Safe tx (its hash may be the executing tx's)
          href={tx.nonce === undefined ? getSafeQueueUrl(tx.safe) : getSafeTxUrl(tx.safe, tx.hash)}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex items-center gap-0.5 text-xs text-muted-foreground transition-colors hover:text-primary"
        >
          Open in Safe{"{Wallet}"}
          <ArrowUpRight className="size-3" />
        </a>
      </div>
      <button
        type="button"
        aria-label="Stop following this transaction"
        title="Stop following it here (it stays in your Safe)"
        onClick={() => removeSafeTx(tx.key)}
        className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <X className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * The Safe transactions the app sent, until their owners execute them
 * (lib/safe): followed from any page and across reloads, their signatures shown
 * here, their outcome reported and the reads refreshed then.
 */
export function SafeTxs() {
  const txs = useSafeTxs();
  const queryClient = useQueryClient();

  useEffect(() => {
    const nextChainPollAt = new Map<string, number>();
    const nextServicePollAt = new Map<string, number>();
    const lastServicePollAt = new Map<string, number>();
    const serviceFailures = new Map<string, number>();
    // the checks under way: each on its own, so a slow one holds no other back
    const running = new Set<string>();
    let isStopped = false;

    const report = (tx: SafeTx) => {
      void queryClient.invalidateQueries();
      const etherscan = tx.txHash
        ? { label: "View on Etherscan", onClick: openTab(`https://etherscan.io/tx/${tx.txHash}`) }
        : undefined;
      const inSafe = { label: "View in Safe", onClick: openTab(getSafeHistoryUrl(tx.safe)) };
      if (tx.status === "success") {
        toast.success(`${tx.label} confirmed`, { description: "Executed by your Safe.", action: etherscan });
      } else if (tx.status === "failed") {
        toast.error(`${tx.label} failed`, { description: "Executed by your Safe, but it reverted.", action: etherscan });
      } else if (tx.status === "replaced") {
        toast.warning(`${tx.label} won't go through`, {
          description: "It's no longer in your Safe's queue: replaced, e.g. by its rejection, or deleted.",
          action: inSafe,
        });
      } else {
        toast.warning(`${tx.label}: outcome unknown`, {
          description: "It can't be told from here how it went: check it in your Safe.",
          action: inSafe,
        });
      }
    };

    const apply = (key: string, update: Partial<SafeTx>) => {
      const tx = getSafeTxs().find((x) => x.key === key);
      // dismissed meanwhile
      if (isStopped || !tx) return;
      // the Safe executed something: the app's reads may be behind, whichever tx it was
      if (update.safeNonce !== undefined && tx.safeNonce !== undefined && update.safeNonce !== tx.safeNonce) {
        void queryClient.invalidateQueries();
      }
      const fields = Object.keys(update) as (keyof SafeTx)[];
      if (fields.some((field) => update[field] !== tx[field])) updateSafeTx(key, update);
      const updated = getSafeTxs().find((x) => x.key === key);
      if (updated && isSettledSafeTx(updated)) {
        report(updated);
        removeSafeTx(key);
      }
    };

    const check = async (id: string, key: string, poll: () => Promise<Partial<SafeTx>>) => {
      if (running.has(id)) return false;
      running.add(id);
      try {
        apply(key, await withTimeout(poll()));
        return true;
      } finally {
        running.delete(id);
      }
    };

    const checkService = async (tx: SafeTx, now: number) => {
      nextServicePollAt.set(tx.key, now + servicePollInterval(tx));
      lastServicePollAt.set(tx.key, now);
      try {
        if (await check(`service:${tx.key}`, tx.key, () => pollSafeTxOnService(tx))) serviceFailures.delete(tx.key);
      } catch {
        // the chain goes on without it, so it's asked again much later
        const failures = (serviceFailures.get(tx.key) ?? 0) + 1;
        serviceFailures.set(tx.key, failures);
        nextServicePollAt.set(tx.key, Date.now() + serviceRetryDelay(failures));
      }
    };

    const tick = () => {
      const now = Date.now();
      getSafeTxs()
        .filter((tx) => !isSettledSafeTx(tx))
        .forEach((tx) => {
          if (now >= (nextChainPollAt.get(tx.key) ?? 0)) {
            nextChainPollAt.set(tx.key, now + chainPollInterval(tx));
            // the RPC failing: tried again at the next poll
            check(`chain:${tx.key}`, tx.key, () => pollSafeTxOnChain(tx)).catch(() => undefined);
          }
          // what it executes under is on the chain, and not a Safe tx the service knows
          if (tx.status !== "executing" && now >= (nextServicePollAt.get(tx.key) ?? 0)) void checkService(tx, now);
        });
    };

    // back on the app, e.g. from Safe{Wallet}'s tab where it was just executed:
    // everything checked at once
    const checkNow = () => {
      if (document.hidden) return;
      nextChainPollAt.clear();
      getSafeTxs().forEach((tx) => {
        if (serviceFailures.has(tx.key)) return;
        const soonest = (lastServicePollAt.get(tx.key) ?? 0) + SERVICE_MIN_INTERVAL_MS;
        nextServicePollAt.set(tx.key, Math.min(nextServicePollAt.get(tx.key) ?? 0, soonest));
      });
      tick();
    };

    const timer = setInterval(tick, 1_000);
    tick();
    document.addEventListener("visibilitychange", checkNow);
    window.addEventListener("focus", checkNow);
    return () => {
      isStopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", checkNow);
      window.removeEventListener("focus", checkNow);
    };
  }, [queryClient]);

  const pending = txs.filter((tx) => !isSettledSafeTx(tx));
  if (!pending.length) return null;

  // bottom-left beside the toasts (bottom-right) from sm on, across the bottom on a phone
  return (
    <div className="fixed inset-x-4 bottom-4 z-40 space-y-2 sm:inset-x-auto sm:bottom-6 sm:left-6 sm:w-[340px]">
      {pending.map((tx) => (
        <SafeTxCard key={tx.key} tx={tx} />
      ))}
    </div>
  );
}
