"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { Boxes, ChevronDown, ExternalLink, MessageSquare, PlusCircle, Search, ThumbsUp, Vote } from "lucide-react";
import { useCollateralRequests, type CollateralRequestGroup } from "@/hooks/use-collateral-requests";
import { RequestCollateralModal } from "@/components/requests/request-collateral-modal";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { shortAddress, formatDate, shortenNumber } from "@/lib/format";

const ETHERSCAN = "https://etherscan.io/address/";

/** Format an INV score; sub-1 dust (e.g. 7e-18) reads as 0. */
function fmtScore(score: number): string {
  if (!score || score < 1) return "0";
  return shortenNumber(score, 2);
}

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

function RequestGroupCard({
  group,
  onPlusOne,
  alreadyRequested,
}: {
  group: CollateralRequestGroup;
  onPlusOne: (group: CollateralRequestGroup) => void;
  alreadyRequested: boolean;
}) {
  const [open, setOpen] = useState(false);
  const hasComments = group.comments.length > 0;

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center gap-2 p-4 transition-colors hover:bg-accent/40">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left"
          aria-expanded={open}
        >
          <span className="flex relative size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Boxes className="size-5" />
            <div className="absolute top-0 left-0 right-0 bottom-0" style={{
              backgroundSize: 'contain',
              borderRadius: '100px',
              backgroundImage: (group.symbol === 'sinvUSD' ? `url('https://app.monolith.market/invUSD.png')` : `url('https://token-icons.llamao.fi/icons/tokens/1/${group.address?.toLowerCase()}?h=64&w=64')`),
            }}>&nbsp;</div>
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="truncate font-semibold">{group.symbol}</span>
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                {group.count} request{group.count > 1 ? "s" : ""}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1" title="Total INV score backing this collateral">
                <Vote className="size-3" />
                {fmtScore(group.invScore)} INV
              </span>
              <span className="inline-flex items-center gap-1">
                · <MessageSquare className="size-3" />
                {group.comments.length} comment{group.comments.length === 1 ? "" : "s"}
              </span>
              <span>· latest {timeAgo(group.latestTimestamp)}</span>
              {group.address && (
                <span className="inline-flex items-center gap-1">
                  · <AddressLink address={group.address} />
                </span>
              )}
            </div>
          </div>
        </button>
        {alreadyRequested ? (
          <span
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2.5 text-xs font-medium text-primary"
            title="You already requested this collateral"
          >
            <ThumbsUp className="size-3.5 fill-current" /> +1
          </span>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 gap-1 px-2.5"
            onClick={() => onPlusOne(group)}
            title={`+1 — request ${group.symbol} too`}
          >
            <ThumbsUp className="size-3.5" /> +1
          </Button>
        )}
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? "Collapse" : "Expand"}
          className="shrink-0 text-muted-foreground"
        >
          <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
        </button>
      </div>

      {open && (
        <div className="space-y-2 border-t border-border/60 bg-background/40 p-4">
          {!hasComments && <p className="text-sm text-muted-foreground">No comments for this collateral.</p>}
          {group.comments.map((c, i) => (
            <div key={`${c.account}-${c.timestamp}-${i}`} className="rounded-lg border border-border/60 bg-card p-3">
              <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <AddressLink address={c.account} />
                  <span
                    className="inline-flex items-center gap-1 tabular-nums"
                    title="Requester's INV score"
                  >
                    <Vote className="size-3" />
                    {fmtScore(c.invScore)} INV
                  </span>
                </div>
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

export function CollateralRequestsTab() {
  const { groups, totalRequests, isLoading, isError } = useCollateralRequests();
  const { address } = useAccount();
  const myAddress = address?.toLowerCase();
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"requests" | "power">("requests");
  const [submitOpen, setSubmitOpen] = useState(false);
  const [prefill, setPrefill] = useState<{ collateral?: string; description?: string } | undefined>();

  const filtered = groups.filter((g) => g.symbol.toLowerCase().includes(search.toLowerCase().trim()));
  const sorted = [...filtered].sort((a, b) =>
    sort === "power"
      ? b.invScore - a.invScore || b.count - a.count
      : b.count - a.count || b.latestTimestamp - a.latestTimestamp,
  );

  function openBlank() {
    setPrefill(undefined);
    setSubmitOpen(true);
  }
  function plusOne(group: CollateralRequestGroup) {
    setPrefill({ collateral: group.address || group.symbol, description: "+1" });
    setSubmitOpen(true);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Collateral types the community wants added to FiRM, grouped by token. Each request can carry a comment.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="text-sm text-muted-foreground">
            {!isLoading && !isError && groups.length > 0 ? (
              <>
                <span className="font-semibold text-foreground tabular-nums">{groups.length}</span> collaterals ·{" "}
                <span className="font-semibold text-foreground tabular-nums">{totalRequests}</span> requests
              </>
            ) : (
              ""
            )}
          </span>
          {!isLoading && !isError && groups.length > 0 && (
            <div className="inline-flex items-center rounded-full border border-border/60 bg-muted/40 p-0.5 text-xs">
              {(
                [
                  ["requests", "Requests"],
                  ["power", "INV power"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSort(key)}
                  className={cn(
                    "rounded-full px-2.5 py-1 font-medium transition-colors",
                    sort === key
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:flex-initial">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search symbol…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-9 w-full rounded-full pl-9 sm:w-40"
            />
          </div>
          <Button className="shrink-0 gap-1.5 whitespace-nowrap" onClick={openBlank}>
            <PlusCircle className="size-4" /> Suggest collateral
          </Button>
        </div>
      </div>

      <RequestCollateralModal open={submitOpen} onOpenChange={setSubmitOpen} initial={prefill} />

      <div className="space-y-3">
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
          sorted.map((g) => (
            <RequestGroupCard
              key={g.symbol}
              group={g}
              onPlusOne={plusOne}
              alreadyRequested={!!myAddress && g.accounts.includes(myAddress)}
            />
          ))}

        {!isLoading && !isError && groups.length > 0 && filtered.length === 0 && (
          <div className="rounded-xl border border-dashed border-border py-10 text-center text-sm text-muted-foreground">
            No collateral matches “{search}”.
          </div>
        )}
      </div>
    </div>
  );
}
