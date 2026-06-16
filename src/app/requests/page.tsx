"use client";

import { useState } from "react";
import { Boxes, ChevronDown, ExternalLink, MessageSquare, Search } from "lucide-react";
import { useCollateralRequests, type CollateralRequestGroup } from "@/hooks/use-collateral-requests";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { shortAddress, formatDate } from "@/lib/format";

const SUBMIT_URL = "https://www.inverse.finance/firm/request-collateral";
const ETHERSCAN = "https://etherscan.io/address/";

function timeAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}

function AddressLink({ address, label }: { address: string; label?: string }) {
  return (
    <a
      href={`${ETHERSCAN}${address}`}
      target="_blank"
      rel="noreferrer"
      onClick={(e) => e.stopPropagation()}
      className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
    >
      {label ?? shortAddress(address)}
      <ExternalLink className="size-3" />
    </a>
  );
}

function RequestGroupCard({ group }: { group: CollateralRequestGroup }) {
  const [open, setOpen] = useState(false);
  const hasComments = group.comments.length > 0;

  return (
    <Card className="overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 p-4 text-left transition-colors hover:bg-accent/40"
        aria-expanded={open}
      >
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Boxes className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{group.symbol}</span>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
              {group.count} request{group.count > 1 ? "s" : ""}
            </span>
            {group.address && <AddressLink address={group.address} />}
          </div>
          <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <MessageSquare className="size-3" />
              {group.comments.length} comment{group.comments.length === 1 ? "" : "s"}
            </span>
            <span>· latest {timeAgo(group.latestTimestamp)}</span>
          </div>
        </div>
        <ChevronDown
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div className="space-y-2 border-t border-border/60 bg-background/40 p-4">
          {!hasComments && <p className="text-sm text-muted-foreground">No comments for this collateral.</p>}
          {group.comments.map((c, i) => (
            <div key={`${c.account}-${c.timestamp}-${i}`} className="rounded-lg border border-border/60 bg-card p-3">
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <AddressLink address={c.account} />
                <span title={formatDate(c.timestamp)}>{timeAgo(c.timestamp)}</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{c.description}</p>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function RequestsPage() {
  const { groups, totalRequests, isLoading, isError } = useCollateralRequests();
  const [search, setSearch] = useState("");

  const filtered = groups.filter((g) => g.symbol.toLowerCase().includes(search.toLowerCase().trim()));

  return (
    <div className="relative mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-20 mx-auto h-72 max-w-2xl rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative mb-8 text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Collateral Requests</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Collateral suggestions submitted by the community for FiRM.
        </p>
        <a
          href={SUBMIT_URL}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Submit a collateral request <ExternalLink className="size-4" />
        </a>
      </div>

      {!isLoading && !isError && groups.length > 0 && (
        <div className="relative mb-4 flex items-center justify-between gap-3">
          <span className="text-sm text-muted-foreground">
            <span className="font-semibold text-foreground tabular-nums">{groups.length}</span> collaterals ·{" "}
            <span className="font-semibold text-foreground tabular-nums">{totalRequests}</span> requests
          </span>
          <div className="relative max-w-xs">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search symbol…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-full pl-9"
            />
          </div>
        </div>
      )}

      <div className="relative space-y-3">
        {isLoading && Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}

        {isError && (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            Couldn&apos;t load collateral requests right now. Please try again later.
          </div>
        )}

        {!isLoading && !isError && groups.length === 0 && (
          <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
            No collateral requests yet.
          </div>
        )}

        {!isLoading &&
          !isError &&
          filtered.map((g) => <RequestGroupCard key={g.symbol} group={g} />)}

        {!isLoading && !isError && groups.length > 0 && filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
            No collateral matches “{search}”.
          </div>
        )}
      </div>
    </div>
  );
}
