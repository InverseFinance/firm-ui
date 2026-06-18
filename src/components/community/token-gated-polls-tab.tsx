"use client";

import { useCallback, useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { signMessage } from "@wagmi/core";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { CheckCircle2, KeyRound, Loader2, Lock } from "lucide-react";
import { wagmiConfig } from "@/lib/wagmi";
import { apiPost } from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

type PollAnswer = { value: string; label: string; votes: number };
type Poll = { question: string; answers: PollAnswer[] };

/** localStorage key holding the verification signature for an account. */
const sigKey = (account: string) => `firm-gated-polls-sig:${account.toLowerCase()}`;

const signText = (account: string) => `Verifying that I own ${account.toLowerCase()}`;

function readStoredSig(account: string): string | null {
  try {
    return localStorage.getItem(sigKey(account));
  } catch {
    return null;
  }
}

function PollCard({ poll }: { poll: Poll }) {
  const total = poll.answers.reduce((sum, a) => sum + (a.votes || 0), 0);
  return (
    <Card className="p-4">
      <p className="font-semibold">{poll.question}</p>
      <div className="mt-3 space-y-2">
        {poll.answers.map((a, i) => {
          const pct = total > 0 ? (a.votes / total) * 100 : 0;
          return (
            <div key={`${a.value}-${i}`} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span>{a.label}</span>
                <span className="tabular-nums text-muted-foreground">
                  {a.votes.toLocaleString()} · {pct.toFixed(0)}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full bg-primary/70" style={{ width: `${pct}%` }} />
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function TokenGatedPollsTab() {
  const { address, isConnected } = useAccount();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [status, setStatus] = useState<"idle" | "signing" | "loading">("idle");
  const [error, setError] = useState<string | null>(null);

  const loadPolls = useCallback(async (account: string, sig: string) => {
    setStatus("loading");
    setError(null);
    try {
      const res = await apiPost<unknown>("/gated-polls", { account, sig });
      // the API may wrap the array, or return {status:'error'} for non-holders / bad sig
      const obj = (res ?? {}) as Record<string, unknown>;
      if (obj.status === "error") {
        try {
          localStorage.removeItem(sigKey(account));
        } catch {}
        setPolls(null);
        setError((obj.message as string) || "Verification failed — only INV holders can view the polls.");
        setStatus("idle");
        return;
      }
      const list = (
        Array.isArray(res) ? res : (obj.polls ?? obj.data ?? [])
      ) as Poll[];
      setPolls(list);
      setStatus("idle");
    } catch {
      setError("Couldn't load the polls right now. Please try again.");
      setStatus("idle");
    }
  }, []);

  // auto-load with a stored signature so the user only signs once per account
  useEffect(() => {
    setPolls(null);
    setError(null);
    setStatus("idle");
    if (!address) return;
    const stored = readStoredSig(address);
    if (stored) loadPolls(address, stored);
  }, [address, loadPolls]);

  async function signIn() {
    if (!address) return;
    setStatus("signing");
    setError(null);
    let sig: string;
    try {
      sig = await signMessage(wagmiConfig, { message: signText(address) });
    } catch {
      setError("Signature request rejected.");
      setStatus("idle");
      return;
    }
    try {
      localStorage.setItem(sigKey(address), sig);
    } catch {}
    await loadPolls(address, sig);
  }

  // verified — show the polls
  if (polls) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
            <CheckCircle2 className="size-4 text-success" />
            You're one of us <span className="font-mono text-foreground">{address ? shortAddress(address) : ""}</span>
          </p>
          <span className="text-xs text-muted-foreground">Voting coming soon</span>
        </div>
        {polls.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            No polls are open right now.
          </div>
        ) : (
          polls.map((p, i) => <PollCard key={`${p.question}-${i}`} poll={p} />)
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
          The token-gated polls are reserved for INV token holders (min. 10 INV balance or voting power). Sign in with your wallet to verify you hold
          INV and unlock the polls.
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
