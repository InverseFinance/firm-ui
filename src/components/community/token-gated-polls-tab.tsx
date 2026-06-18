"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { signMessage } from "@wagmi/core";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Check, CheckCircle2, ChevronDown, Eye, EyeOff, KeyRound, Loader2, Lock, Search } from "lucide-react";
import { wagmiConfig } from "@/lib/wagmi";
import { apiPost, apiPut } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shortAddress, shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

type PollAnswer = {
  value: string;
  label: string;
  nbVotes?: number;
  totalInvScore?: number;
  // legacy fallback
  invScore?: number;
};
type Poll = {
  question: string;
  active?: boolean;
  answers: PollAnswer[];
  totalInvScore?: number;
  // the connected account's INV voting power for this poll
  myScore?: number;
  // the connected account's current vote (value)
  myVote?: string;
  // identifier used as the `poll` param when voting (defensive across field names)
  pollCode?: string;
  code?: string;
  id?: string | number;
  // legacy fallbacks for the user's vote
  userAnswer?: string;
  vote?: string;
  votedAnswer?: string;
};

/** localStorage key holding the verification signature for an account. */
const sigKey = (account: string) => `firm-gated-polls-sig:${account.toLowerCase()}`;
const signText = (account: string) => `Verifying that I own ${account.toLowerCase()}`;

const pollId = (p: Poll) => String(p.pollCode ?? p.code ?? p.id ?? "");
const userVoteOf = (p: Poll): string | null => p.myVote ?? p.userAnswer ?? p.vote ?? p.votedAnswer ?? null;
const isPollActive = (p: Poll) => p.active !== false;
const answerVotes = (a: PollAnswer) => a.nbVotes ?? 0;
const answerScore = (a: PollAnswer) => a.totalInvScore ?? a.invScore ?? 0;

function readStoredSig(account: string): string | null {
  try {
    return localStorage.getItem(sigKey(account));
  } catch {
    return null;
  }
}

function PollCard({
  poll,
  voting,
  collapsed,
  onToggle,
  onVote,
  error,
}: {
  poll: Poll;
  voting: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onVote: (value: string) => void;
  error?: string | null;
}) {
  const totalVotes = poll.answers.reduce((s, a) => s + answerVotes(a), 0);
  const totalScore = poll.totalInvScore ?? poll.answers.reduce((s, a) => s + answerScore(a), 0);
  const myVote = userVoteOf(poll);
  const myScore = poll.myScore ?? 0;
  const myScoreLabel = myScore > 0 ? `${shortenNumber(myScore, 1)} INV` : null;
  const active = isPollActive(poll);

  return (
    <Card className="overflow-hidden">
      <div className="flex items-start justify-between gap-3 p-4">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={!collapsed}
          className="flex min-w-0 flex-1 items-start gap-2 text-left"
        >
          <ChevronDown
            className={cn(
              "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform",
              !collapsed && "rotate-180",
            )}
          />
          <span className="min-w-0">
            <span className="block font-semibold">{poll.question}</span>
            {collapsed && (
              <span className="mt-0.5 block text-xs tabular-nums text-muted-foreground">
                {totalVotes.toLocaleString()} votes · {shortenNumber(totalScore, 1)} INV
                {myVote != null && <span className="text-primary"> · you voted</span>}
              </span>
            )}
          </span>
        </button>
        <span
          className={cn(
            "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold",
            active ? "bg-success/15 text-success" : "bg-secondary text-muted-foreground",
          )}
        >
          {active ? "Open" : "Closed"}
        </span>
      </div>

      {collapsed ? null : (
        <div className="px-4 pb-4">
          <div className="space-y-2">
            {poll.answers.map((a, i) => {
          const aVotes = answerVotes(a);
          const aScore = answerScore(a);
          const scorePct = totalScore > 0 ? (aScore / totalScore) * 100 : 0;
          const votePct = totalVotes > 0 ? (aVotes / totalVotes) * 100 : 0;
          const selected = myVote != null && a.value === myVote;
          const clickable = active && !voting;
          return (
            <button
              key={`${a.value}-${i}`}
              type="button"
              disabled={!clickable}
              onClick={() => onVote(a.value)}
              title={`${aVotes.toLocaleString()} votes (${votePct.toFixed(0)}%) · ${shortenNumber(
                aScore,
                2,
              )} INV (${scorePct.toFixed(0)}%)`}
              className={cn(
                "relative block w-full overflow-hidden rounded-lg border p-2.5 text-left transition-colors",
                selected ? "border-primary/60 bg-primary/[0.06]" : "border-border/60",
                clickable ? "cursor-pointer hover:border-primary/40 hover:bg-accent/40" : "cursor-default",
              )}
            >
              {/* INV-power share as a subtle fill behind the row */}
              <div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 left-0 bg-primary/10"
                style={{ width: `${scorePct}%` }}
              />
              <div className="relative flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                  {selected ? (
                    <Check className="size-3.5 shrink-0 text-primary" />
                  ) : (
                    <span className="size-3.5 shrink-0 rounded-full border border-muted-foreground/40" />
                  )}
                  {a.label}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {aVotes.toLocaleString()} votes · {shortenNumber(aScore, 1)} INV
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span className="tabular-nums">
          Total: <span className="font-medium text-foreground">{totalVotes.toLocaleString()}</span> votes ·{" "}
          <span className="font-medium text-foreground">{shortenNumber(totalScore, 1)}</span> INV
        </span>
        {voting ? (
          <span className="inline-flex items-center gap-1">
            <Loader2 className="size-3 animate-spin" /> Submitting…
          </span>
        ) : myVote != null ? (
          <span className="inline-flex items-center gap-1 text-primary">
            <Check className="size-3" /> You voted{myScoreLabel ? ` · ${myScoreLabel}` : ""}
            {active ? " · tap to change" : ""}
          </span>
        ) : active ? (
          <span>{myScoreLabel ? `Vote with ${myScoreLabel}` : "Tap an option to vote"}</span>
        ) : null}
      </div>

          {error && <p className="mt-2 text-xs text-destructive">{error}</p>}
        </div>
      )}
    </Card>
  );
}

export function TokenGatedPollsTab() {
  const { address, isConnected } = useAccount();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [sig, setSig] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "signing" | "loading">("idle");
  const [error, setError] = useState<string | null>(null);
  const [votingCode, setVotingCode] = useState<string | null>(null);
  const [voteErr, setVoteErr] = useState<{ code: string; message: string } | null>(null);
  const [search, setSearch] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  // per-poll expand overrides (default: active polls open, closed collapsed)
  const [expandOverride, setExpandOverride] = useState<Record<string, boolean>>({});

  const loadPolls = useCallback(async (account: string, signature: string, opts?: { silent?: boolean }) => {
    setSig(signature);
    if (!opts?.silent) setStatus("loading");
    setError(null);
    try {
      const res = await apiPost<unknown>("/gated-polls", { account, sig: signature });
      const obj = (res ?? {}) as Record<string, unknown>;
      if (obj.status === "error") {
        try {
          localStorage.removeItem(sigKey(account));
        } catch {}
        if (!opts?.silent) {
          setPolls(null);
          setError((obj.message as string) || "Verification failed — only INV holders can view the polls.");
        }
        setStatus("idle");
        return;
      }
      const list = (Array.isArray(res) ? res : (obj.polls ?? obj.data ?? [])) as Poll[];
      setPolls(list);
      setStatus("idle");
    } catch {
      if (!opts?.silent) setError("Couldn't load the polls right now. Please try again.");
      setStatus("idle");
    }
  }, []);

  // auto-load with a stored signature so the user only signs once per account
  useEffect(() => {
    setPolls(null);
    setError(null);
    setVoteErr(null);
    setStatus("idle");
    setSearch("");
    setShowClosed(false);
    setExpandOverride({});
    if (!address) {
      setSig(null);
      return;
    }
    const stored = readStoredSig(address);
    if (stored) loadPolls(address, stored);
  }, [address, loadPolls]);

  async function signIn() {
    if (!address) return;
    setStatus("signing");
    setError(null);
    let signature: string;
    try {
      signature = await signMessage(wagmiConfig, { message: signText(address) });
    } catch {
      setError("Signature request rejected.");
      setStatus("idle");
      return;
    }
    try {
      localStorage.setItem(sigKey(address), signature);
    } catch {}
    await loadPolls(address, signature);
  }

  async function vote(poll: Poll, answer: string) {
    const code = pollId(poll);
    if (!address || !sig || !code) return;
    setVotingCode(code);
    setVoteErr(null);
    try {
      const res = await apiPut<unknown>("/gated-polls", { account: address, sig, poll: code, answer });
      const obj = (res ?? {}) as Record<string, unknown>;
      if (obj.status === "error") {
        setVoteErr({ code, message: (obj.message as string) || "Your vote couldn't be recorded." });
      } else {
        // refresh counts + the user's recorded vote without flashing the skeletons
        await loadPolls(address, sig, { silent: true });
      }
    } catch {
      setVoteErr({ code, message: "Couldn't submit your vote. Please try again." });
    } finally {
      setVotingCode(null);
    }
  }

  // verified — show the polls
  if (polls) {
    const q = search.trim().toLowerCase();
    const closedCount = polls.filter((p) => !isPollActive(p)).length;
    const visible = polls.filter((p) => {
      if (!showClosed && !isPollActive(p)) return false;
      if (q && !p.question.toLowerCase().includes(q)) return false;
      return true;
    });
    const isExpanded = (p: Poll) => expandOverride[pollId(p)] ?? isPollActive(p);
    const toggle = (p: Poll) => {
      const id = pollId(p);
      setExpandOverride((prev) => ({ ...prev, [id]: !(prev[id] ?? isPollActive(p)) }));
    };

    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-success" />
            You&apos;re one of us{" "}
            <span className="font-mono text-foreground">{address ? shortAddress(address) : ""}</span>
          </p>
          <span className="text-xs text-muted-foreground">Re-vote anytime while a poll is open.</span>
        </div>

        {polls.length > 0 && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search polls…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-9 w-full rounded-full pl-9"
              />
            </div>
            {closedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowClosed((s) => !s)}
                className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-full border border-border/60 bg-muted/40 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground sm:self-auto"
              >
                {showClosed ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                {showClosed ? "Hide closed" : `Show closed (${closedCount})`}
              </button>
            )}
          </div>
        )}

        {polls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            No polls are open right now.
          </div>
        ) : visible.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            {q ? (
              <>No polls match “{search}”.</>
            ) : (
              "No open polls right now — use “Show closed” to see past polls."
            )}
          </div>
        ) : (
          visible.map((p, i) => (
            <PollCard
              key={`${pollId(p) || p.question}-${i}`}
              poll={p}
              voting={votingCode === pollId(p)}
              collapsed={!isExpanded(p)}
              onToggle={() => toggle(p)}
              onVote={(value) => vote(p, value)}
              error={voteErr?.code === pollId(p) ? voteErr.message : null}
            />
          ))
        )}
      </div>
    );
  }

  // loading the polls with a stored signature
  if (status === "loading") {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  // gated rest state
  return (
    <div className="flex flex-col items-center gap-4 rounded-2xl border border-border bg-card py-14 text-center">
      <span className="flex size-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
        <Lock className="size-7" />
      </span>
      <div className="max-w-sm px-6">
        <h3 className="text-xl font-semibold">Are you one of us?</h3>
        <p className="mt-2 text-sm text-muted-foreground">
          The token-gated polls are reserved for INV token holders (min. 10 INV balance or voting power). Sign in
          with your wallet to verify you hold INV and unlock the polls.
        </p>
      </div>

      {error && (
        <div className="mx-6 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      {!isConnected ? (
        <ConnectButton.Custom>
          {({ openConnectModal }) => (
            <Button size="lg" className="gap-1.5" onClick={openConnectModal}>
              Connect wallet
            </Button>
          )}
        </ConnectButton.Custom>
      ) : (
        <Button size="lg" className="gap-1.5" disabled={status === "signing"} onClick={signIn}>
          {status === "signing" ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Check your wallet…
            </>
          ) : (
            <>
              <KeyRound className="size-4" /> Sign in (once)
            </>
          )}
        </Button>
      )}
    </div>
  );
}

