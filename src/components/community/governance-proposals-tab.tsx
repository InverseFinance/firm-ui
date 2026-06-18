"use client";

import { ExternalLink } from "lucide-react";
import { useProposals, type Proposal } from "@/hooks/use-proposals";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { shortenNumber, formatDate } from "@/lib/format";

const INVERSE = "https://www.inverse.finance";

function statusTone(status: string): string {
  const s = status.toLowerCase();
  if (s === "executed" || s === "succeeded" || s === "queued") return "bg-success/15 text-success";
  if (s === "active") return "bg-primary/15 text-primary";
  if (s === "defeated" || s === "canceled" || s === "cancelled" || s === "expired")
    return "bg-destructive/15 text-destructive";
  return "bg-secondary text-muted-foreground";
}

function ProposalRow({ p }: { p: Proposal }) {
  const total = (p.forVotes || 0) + (p.againstVotes || 0);
  const forPct = total > 0 ? (p.forVotes / total) * 100 : 0;
  return (
    <a
      href={`${INVERSE}/governance/proposals/${p.era}/${p.proposalNum}`}
      target="_blank"
      rel="noreferrer"
      className="group block rounded-xl border border-border/60 bg-card p-4 transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-[0_0_24px_-14px_var(--color-primary)]"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="tabular-nums">#{p.proposalNum}</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize",
                statusTone(p.status),
              )}
            >
              {p.status}
            </span>
            <span>· {formatDate(p.startTimestamp)}</span>
          </div>
          <p className="mt-1 truncate font-medium">{p.title || "Untitled proposal"}</p>
        </div>
        <ExternalLink className="mt-1 size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
      </div>

      {total > 0 && (
        <div className="mt-3 space-y-1">
          <div className="flex justify-between text-xs tabular-nums text-muted-foreground">
            <span className="text-success">For {shortenNumber(p.forVotes, 1)}</span>
            <span className="text-destructive">Against {shortenNumber(p.againstVotes, 1)}</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-destructive/30">
            <div className="h-full rounded-full bg-success" style={{ width: `${forPct}%` }} />
          </div>
        </div>
      )}
    </a>
  );
}

export function GovernanceProposalsTab() {
  const { proposals, isLoading, isError } = useProposals(20);

  return (
    <div className="space-y-4">
      <div className="flex flex-col space-y1">
        <p className="text-sm text-muted-foreground">
          INV tokenholders above the required threshold can independantely submit new governance proposals.
        </p>
        <p className="text-sm text-muted-foreground">
          Below are the 20 most recent on-chain governance proposals. Select one to view the full details on inverse.finance.
        </p>
      </div>


      <div className="space-y-3">
        {isLoading && Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-24 w-full rounded-xl" />)}

        {isError && (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            Couldn&apos;t load proposals right now. Please try again later.
          </div>
        )}

        {!isLoading && !isError && proposals.map((p) => <ProposalRow key={p.id} p={p} />)}
      </div>
    </div>
  );
}
