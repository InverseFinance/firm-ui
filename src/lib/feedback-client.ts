// The feedback system's client side, for the Feedback tab, the question to a borrower who left a market
// and /feedbacks (lib/feedback.ts holds the rules both sides share, lib/server/feedback.ts the server's).
// Monolith's (monolith-ui's lib/feedback.ts), on FiRM's markets.
import { useEffect, useState, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  getExitFeedbackMarket,
  getFeedbackBudget,
  isTxHash,
  type ExitReason,
  type ExitType,
  type FeedbackBudget,
  type FeedbackEntry,
  type FeedbackError,
  type FeedbackKind,
  type FeedbackLimitScope,
  type FeedbackQuota,
} from "@/lib/feedback";
import { getQueryClient } from "@/lib/query-client";

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type FeedbackPayload = {
  kind: FeedbackKind;
  // an exit answer's: how the wallet left, its position closed or its debt repaid in full
  exitType?: ExitType;
  reason?: ExitReason;
  text?: string;
  account?: string;
  chainId?: number;
  // an exit answer's market, its address
  market?: string;
  path?: string;
  // an exit answer's: the transaction that did it, and the wallet's signature of the answer
  // (getExitFeedbackMessage), or for a Safe one of its owners' (`signer`, getSafeOwnerSignature)
  txHash?: string;
  signature?: string;
  signer?: string;
};

export type FeedbackSendResult =
  | { ok: true }
  // isLimited: refused at a limit, everyone's or its IP's; the form's notice says which and until when
  // (from the quota answered with), or else message does. code: why, as the server said
  | { ok: false; isLimited: boolean; message: string; code?: FeedbackError };

// refused as obvious spam (isLikelySpam), here before it's sent or by the server: nothing is stored or
// counted, the sender can reword it
export const FEEDBACK_SPAM_MESSAGE =
  "This looks like spam or code, so it can't be sent. If it's a real message, please reword it.";

// what the form says when the server refuses a feedback, by why (its code)
const REFUSAL_MESSAGES: Partial<Record<FeedbackError, string>> = {
  spam: FEEDBACK_SPAM_MESSAGE,
  duplicate: "This exact feedback was already sent.",
  answered: "An answer was already sent for this transaction.",
  signature: "Your wallet's signature couldn't be checked, so your answer wasn't sent.",
  pending: "We can't see your transaction yet. Please try again in a moment.",
  "not-closed": "This transaction didn't close your position, so your answer wasn't sent.",
  "not-repaid": "This transaction didn't repay all your debt, so your answer wasn't sent.",
};

// A budget's quota on this device's clock: retryAt is when the server's wait (retryIn) ends, counted from
// its answer, so a clock that's off doesn't open a form the server refuses
type LocalFeedbackQuota = { limit: number; remaining: number; retryAt: number | null; limitedBy?: FeedbackLimitScope };

const toLocalQuota = (quota: FeedbackQuota | undefined): LocalFeedbackQuota | undefined => {
  if (typeof quota?.remaining !== "number") return undefined;
  return {
    limit: quota.limit,
    remaining: quota.remaining,
    retryAt: typeof quota.retryIn === "number" ? Date.now() + quota.retryIn : null,
    ...((quota.limitedBy === "all" || quota.limitedBy === "ip") && { limitedBy: quota.limitedBy }),
  };
};

// an exit answer's market: from one IP, an answer a day on each
export type QuotaMarket = { chainId: number; address: string };

const quotaKey = (budget: FeedbackBudget, market?: QuotaMarket) => [
  "feedback-quota",
  budget,
  ...(budget === "exit" && market ? [market.chainId, market.address.toLowerCase()] : []),
];

/** A feedback, sent once (a retry could store it twice); the quota it leaves is kept for the forms. */
export async function sendFeedback(payload: FeedbackPayload): Promise<FeedbackSendResult> {
  try {
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await response.json().catch(() => null);
    const quota = toLocalQuota(json?.quota);
    const market =
      payload.chainId !== undefined && payload.market ? { chainId: payload.chainId, address: payload.market } : undefined;

    if (quota) getQueryClient().setQueryData(quotaKey(getFeedbackBudget(payload.kind), market), quota);
    if (response.ok && json?.success) return { ok: true };
    if (response.status === 429) {
      // the notice says until when, unless a slot frees in a moment (or when isn't known)
      const isNoticed = !!quota?.retryAt && quota.remaining === 0 && quota.retryAt - Date.now() > 2_000;
      return {
        ok: false,
        isLimited: true,
        message: isNoticed ? "" : "The feedback limit was reached just now. Please try again in a moment.",
        code: "limit",
      };
    }
    const code: FeedbackError | undefined = typeof json?.code === "string" ? json.code : undefined;
    const message = (code && REFUSAL_MESSAGES[code]) || "Your feedback couldn't be sent. Please try again in a moment.";
    return { ok: false, isLimited: false, message, code };
  } catch {
    return { ok: false, isLimited: false, message: "Your feedback couldn't be sent. Check your connection and try again." };
  }
}

async function fetchQuota(budget: FeedbackBudget, market?: QuotaMarket): Promise<LocalFeedbackQuota> {
  const params =
    budget === "exit"
      ? new URLSearchParams({ kind: "exit", ...(market && { chainId: String(market.chainId), market: market.address }) })
      : undefined;
  const response = await fetch(`/api/feedback${params ? `?${params}` : ""}`);
  const json = await response.json();
  const quota = toLocalQuota(json?.quota);
  if (!response.ok || !json?.success || !quota) throw new Error("Feedback quota unavailable");
  return quota;
}

/**
 * What can still be sent in a budget, by everyone together and from this IP (for an exit answer, on its
 * `market`), read while `enabled` (a form is open): isLimited until one can be sent again (retryAt, on
 * this device's clock), limitedBy which limit it is. Unknown, e.g. while it loads or if it can't be
 * read, it isn't limited: the server says so when a feedback is sent. isRead: read since its market's was
 * asked for (or left by a send), not only a read kept from before (an earlier question's), which an
 * answer sent from this connection elsewhere since may have outdated.
 */
export function useFeedbackQuota(budget: FeedbackBudget, enabled: boolean, market?: QuotaMarket) {
  // isFetchedAfterMount starts over when the query does: another market, or none in between
  const { data: quota, isFetchedAfterMount: isRead } = useQuery({
    queryKey: quotaKey(budget, market),
    queryFn: () => fetchQuota(budget, market),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: false,
    // advisory: a failed read leaves it unknown at once (the exit question waits for it), not after a retry
    retry: false,
  });
  const [now, setNow] = useState(() => Date.now());
  const retryAt = quota?.remaining === 0 ? (quota.retryAt ?? null) : null;
  const isLimited = !!retryAt && retryAt > now;
  const marketKey = market && `${market.chainId}-${market.address.toLowerCase()}`;

  // free again at retryAt: the form opens up then
  useEffect(() => {
    setNow(Date.now());
    if (!retryAt || retryAt <= Date.now()) return;
    const timer = setTimeout(
      () => {
        setNow(Date.now());
        void getQueryClient().invalidateQueries({ queryKey: quotaKey(budget, market) });
      },
      Math.min(retryAt - Date.now() + 1_000, 2 ** 31 - 1),
    );
    return () => clearTimeout(timer);
    // the market by its key: a new object each render
  }, [retryAt, budget, marketKey]);

  return {
    isLimited,
    retryAt: isLimited ? retryAt : null,
    limitedBy: isLimited ? (quota?.limitedBy ?? "all") : undefined,
    isRead,
  };
}

/** "at 14:32 (in 3 h 12 min)", "at 09:05 tomorrow (in 22 h)", in the browser's time zone. */
export function formatFeedbackRetryAt(retryAt: number, now = Date.now()) {
  const time = new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit" }).format(retryAt);
  const isToday = new Date(retryAt).toDateString() === new Date(now).toDateString();
  const minutes = Math.max(1, Math.ceil((retryAt - now) / 60_000));
  const hours = Math.floor(minutes / 60);
  const wait = hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`;
  return `at ${time}${isToday ? "" : " tomorrow"} (in ${wait})`;
}

// ---------------------------------------------------------------------------
// Asking why a borrower left
// ---------------------------------------------------------------------------

export type ExitFeedbackRequest = {
  chainId: number;
  // the market's address, lowercase, and its name
  market: string;
  marketName: string;
  // how the borrower left: their position closed, or their debt repaid in full
  exitType: ExitType;
  // the wallet that left, which signs the answer, and the transaction that did it
  account: string;
  txHash: string;
};

// Asked once per market and wallet in a week, however they left: a borrower who closes and reopens, or
// repays and then withdraws, isn't asked each time. Once the question shows: one held back by a limit
// (ExitFeedbackModal) wasn't asked
const ASKED_STORAGE_KEY = "firm-exit-feedback-asked";
const ASK_AGAIN_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

let exitRequest: ExitFeedbackRequest | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function readAsked(): Record<string, number> {
  try {
    const asked = JSON.parse(localStorage.getItem(ASKED_STORAGE_KEY) || "{}");
    return asked && typeof asked === "object" ? asked : {};
  } catch {
    return {};
  }
}

// the wallets asked lately, by market
const readRecentlyAsked = (now: number) =>
  Object.fromEntries(
    Object.entries(readAsked()).filter(([, at]) => typeof at === "number" && now - at < ASK_AGAIN_AFTER_MS),
  );

const askedKey = (request: ExitFeedbackRequest) =>
  `${request.chainId}-${request.market.toLowerCase()}-${request.account.toLowerCase()}`;

/** Asks the borrower why they left (ExitFeedbackModal), unless asked lately. */
function requestExitFeedback(request: ExitFeedbackRequest) {
  if (readRecentlyAsked(Date.now())[askedKey(request)]) return;
  exitRequest = request;
  emit();
}

/** The question shown (ExitFeedbackModal): not asked again for a while. */
export function markExitFeedbackAsked(request: ExitFeedbackRequest) {
  const now = Date.now();
  try {
    localStorage.setItem(ASKED_STORAGE_KEY, JSON.stringify({ ...readRecentlyAsked(now), [askedKey(request)]: now }));
  } catch {
    // private browsing: asked again next time
  }
}

export function closeExitFeedback() {
  exitRequest = null;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const useExitFeedbackRequest = () => useSyncExternalStore(subscribe, () => exitRequest, () => null);

/**
 * Once a transaction of the borrower's is confirmed that closed their position on a FiRM market (no debt
 * and no collateral left) or repaid all its debt (exitType), asks them why they left: an answer their
 * wallet signs for that transaction, which the server checks did it. Not without its hash, nor on a
 * market that isn't one of EXIT_FEEDBACK_MARKETS.
 */
export function askWhyBorrowerLeft({
  market,
  account,
  exitType,
  txHash,
}: {
  market: string;
  account: string | undefined;
  exitType: ExitType;
  txHash: string | undefined;
}) {
  const found = getExitFeedbackMarket(1, market);
  if (!found || !account || !isTxHash(txHash)) return;
  requestExitFeedback({
    chainId: found.chainId,
    market: found.address,
    marketName: found.name,
    exitType,
    account,
    txHash,
  });
}

// ---------------------------------------------------------------------------
// Listing
// ---------------------------------------------------------------------------

export type FeedbacksResponse = {
  timestamp: number;
  feedbacks: FeedbackEntry[];
  filteredCount: number;
  filtered?: FeedbackEntry[];
};

export const useFeedbacks = (withFiltered: boolean) =>
  useQuery({
    queryKey: ["feedbacks", withFiltered],
    queryFn: async (): Promise<FeedbacksResponse> => {
      const response = await fetch(`/api/feedbacks${withFiltered ? "?filtered=1" : ""}`);
      const json = await response.json();
      if (!response.ok || !json?.success) throw new Error("Feedbacks unavailable");
      return json;
    },
    refetchInterval: 60_000,
    // the list stays while the filtered ones load
    placeholderData: (previous) => previous,
  });
