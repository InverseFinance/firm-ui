"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { BadgeCheck, Inbox, RefreshCw } from "lucide-react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  EXIT_REASONS,
  getExitFeedbackMarket,
  getFeedbackFilter,
  isTxHash,
  type FeedbackEntry,
  type FeedbackFilter,
  type FeedbackKind,
} from "@/lib/feedback";
import { useFeedbacks } from "@/lib/feedback-client";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 50;

const KINDS: Record<FeedbackKind, { label: string; plural: string; variant: BadgeProps["variant"] }> = {
  exit: { label: "Exit", plural: "Exits", variant: "default" },
  bug: { label: "Bug", plural: "Bugs", variant: "warning" },
  feature: { label: "Feature", plural: "Features", variant: "success" },
  comment: { label: "Comment", plural: "Comments", variant: "muted" },
};

const isAddressText = (value: unknown): value is string => typeof value === "string" && /^0x[0-9a-fA-F]{40}$/.test(value);

// "9 Dec 2026, 14:32 UTC"
const formatUtcDateTime = (timestamp: number) =>
  `${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: "UTC",
  }).format(timestamp)} UTC`;

function EtherscanLink({ value, type = "address" }: { value: string; type?: "address" | "tx" }) {
  return (
    <a
      href={`https://etherscan.io/${type}/${value}`}
      target="_blank"
      rel="noreferrer"
      title={value}
      className="font-mono text-foreground/80 hover:text-primary hover:underline"
    >
      {type === "tx" ? `${value.slice(0, 10)}…${value.slice(-6)}` : shortAddress(value)}
    </a>
  );
}

// One feedback. Everything in it is the sender's and shows as text: React escapes it, and nothing is
// rendered as HTML or followed as a link but the wallet address and an exit's transaction, checked to be
// ones. filter: why it's left out of the list, if it is (getFeedbackFilter)
function FeedbackItem({ entry, filter }: { entry: FeedbackEntry; filter?: FeedbackFilter }) {
  const kind = KINDS[entry.kind];
  const market = entry.kind === "exit" ? getExitFeedbackMarket(entry.chainId, entry.market) : undefined;
  const reason = entry.kind === "exit" ? EXIT_REASONS.find((r) => r.value === entry.reason)?.label : undefined;
  // signed by its wallet, whose position its transaction closed or whose debt it repaid, as checked when it was sent
  const isSigned = entry.kind === "exit" && entry.verified === true;

  return (
    <li className="space-y-2 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <Badge variant={kind?.variant ?? "muted"}>
          {kind?.label ?? "Feedback"}
          {market ? ` · ${market.name}` : ""}
        </Badge>
        {filter === "spam" && <Badge variant="destructive">Filtered as spam</Badge>}
        {filter === "unsigned" && <Badge variant="warning">Not signed</Badge>}
        <span className="text-xs tabular-nums text-muted-foreground">
          {typeof entry.createdAt === "number" ? formatUtcDateTime(entry.createdAt) : "–"}
        </span>
      </div>
      {reason && <p className="text-sm font-semibold">{reason}</p>}
      {typeof entry.text === "string" && entry.text && (
        <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">
          {entry.text}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {isAddressText(entry.account) ? (
          <span className="flex flex-wrap items-center gap-1.5">
            {isSigned ? (
              <>
                <BadgeCheck aria-hidden="true" className="size-3.5 text-success" />
                Signed by
              </>
            ) : (
              "From"
            )}
            {isSigned && isAddressText(entry.signer) ? (
              // a Safe's answer, signed by one of its owners
              <>
                <span>
                  <EtherscanLink value={entry.signer} />,
                </span>
                an owner of the Safe
                <EtherscanLink value={entry.account} />
              </>
            ) : (
              <EtherscanLink value={entry.account} />
            )}
            {!isSigned && <span>(not verified)</span>}
          </span>
        ) : (
          <span>No wallet connected</span>
        )}
        {isSigned && isTxHash(entry.txHash) && (
          <span className="flex items-center gap-1.5">
            {entry.exitType === "repaid" ? "Debt repaid in" : "Closed in"}
            <EtherscanLink value={entry.txHash} type="tx" />
          </span>
        )}
        {typeof entry.path === "string" && (
          <span className="flex min-w-0 items-center gap-1.5">
            On
            <code className="font-mono text-foreground/80 [overflow-wrap:anywhere]">{entry.path}</code>
          </span>
        )}
      </div>
    </li>
  );
}

// How many borrowers gave each reason, and on which markets
function ExitReasons({ feedbacks }: { feedbacks: FeedbackEntry[] }) {
  const exits = feedbacks.filter((f) => f.kind === "exit");
  if (!exits.length) return null;

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-semibold">Why borrowers exited</h2>
      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Reason</th>
              <th className="px-4 py-2.5 text-right font-medium">Answers</th>
              <th className="px-4 py-2.5 font-medium">By market</th>
            </tr>
          </thead>
          <tbody>
            {EXIT_REASONS.map((r) => {
              const answers = exits.filter((f) => f.reason === r.value);
              const byMarket = new Map<string, number>();
              for (const f of answers) {
                const name = getExitFeedbackMarket(f.chainId, f.market)?.name ?? "Unknown";
                byMarket.set(name, (byMarket.get(name) ?? 0) + 1);
              }
              return (
                <tr key={r.value} className="border-b border-border/60 last:border-0">
                  <td className="px-4 py-2.5">{r.label}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums">
                    <span className="font-semibold">{answers.length}</span>
                    <span className="ml-2 text-muted-foreground">
                      {Math.round((answers.length / exits.length) * 100)}%
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-muted-foreground">
                    {byMarket.size
                      ? [...byMarket]
                          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
                          .map(([name, count], i) => (
                            // a market's name kept on one line with its count, the line broken between markets
                            <Fragment key={name}>
                              {i > 0 && " · "}
                              <span className="whitespace-nowrap">{`${name} ${count}`}</span>
                            </Fragment>
                          ))
                      : "–"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/**
 * /feedbacks: what users sent, newest first. No link leads here; obvious spam and unsigned exit answers
 * are left out (on request, shown apart).
 */
export function FeedbacksView() {
  const [showFiltered, setShowFiltered] = useState(false);
  const { data, isLoading, isError, isFetching, refetch } = useFeedbacks(showFiltered);
  const [kind, setKind] = useState<"all" | FeedbackKind>("all");
  const [shown, setShown] = useState(PAGE_SIZE);

  const feedbacks = useMemo(() => data?.feedbacks ?? [], [data]);
  const list = useMemo(() => (kind === "all" ? feedbacks : feedbacks.filter((f) => f.kind === kind)), [feedbacks, kind]);
  const countOf = (k: FeedbackKind) => feedbacks.filter((f) => f.kind === k).length;

  useEffect(() => setShown(PAGE_SIZE), [kind]);

  return (
    <div className="relative mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <section className="relative mb-10 space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            <p className="text-sm font-semibold uppercase tracking-widest text-primary">Users&apos; feedback</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Feedbacks</h1>
          </div>
          <div className="flex items-center gap-3">
            {data && <span className="text-sm text-muted-foreground">{feedbacks.length} received</span>}
            <Button size="sm" variant="outline" disabled={isFetching} onClick={() => refetch()}>
              <RefreshCw className={cn(isFetching && "animate-spin")} />
              Refresh
            </Button>
          </div>
        </div>
        <p className="max-w-3xl text-sm text-muted-foreground">
          Exit answers are signed by the wallet whose position closed or whose debt was repaid in full (for a Safe,
          by one of its owners), and their transaction is checked. The Feedback tab&apos;s wallet addresses are the
          ones the senders&apos; browsers reported, not verified.
        </p>
      </section>

      {/* nothing loaded: the error alone, not an empty list under it */}
      {isError && !data ? (
        <p role="alert" className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="font-semibold">Feedbacks unavailable.</span> They couldn&apos;t be loaded. Try again in a
          moment.
        </p>
      ) : (
        <div className="space-y-10">
          <ExitReasons feedbacks={feedbacks} />

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">Received</h2>
              <Tabs value={kind} onValueChange={(value) => setKind(value as "all" | FeedbackKind)}>
                <TabsList aria-label="Feedback type" className="h-auto flex-wrap gap-1 bg-muted/60 p-1">
                  {[
                    { value: "all" as const, label: "All", count: feedbacks.length },
                    ...(Object.keys(KINDS) as FeedbackKind[]).map((k) => ({
                      value: k,
                      label: KINDS[k].plural,
                      count: countOf(k),
                    })),
                  ].map((t) => (
                    <TabsTrigger key={t.value} value={t.value} className="gap-1.5 text-xs">
                      {t.label}
                      <span className="tabular-nums text-muted-foreground">{t.count}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>

            {isLoading ? (
              <div className="space-y-2">
                {[0, 1, 2].map((i) => (
                  <Skeleton key={i} className="h-24 rounded-xl" />
                ))}
              </div>
            ) : !list.length ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-6 py-12 text-center text-muted-foreground">
                <Inbox className="size-6" />
                <p className="text-sm font-medium">
                  {kind === "all" ? "No feedback yet" : `No ${KINDS[kind].plural.toLowerCase()} yet`}
                </p>
              </div>
            ) : (
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <ul className="divide-y divide-border">
                  {list.slice(0, shown).map((entry) => (
                    <FeedbackItem key={entry.id} entry={entry} />
                  ))}
                </ul>
                {list.length > shown && (
                  <div className="flex justify-center border-t border-border p-2">
                    <Button size="sm" variant="ghost" onClick={() => setShown(shown + PAGE_SIZE)}>
                      Show {Math.min(PAGE_SIZE, list.length - shown)} more of {list.length - shown}
                    </Button>
                  </div>
                )}
              </div>
            )}

            {!!data?.filteredCount && (
              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => setShowFiltered(!showFiltered)}
                  className="cursor-pointer text-xs text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground hover:decoration-foreground"
                >
                  {showFiltered ? "Hide" : "Show"} the {data.filteredCount} filtered out: obvious spam, or exit answers
                  not signed
                </button>
                {showFiltered && !!data.filtered?.length && (
                  <div className="overflow-hidden rounded-xl border border-border bg-card opacity-80">
                    <ul className="divide-y divide-border">
                      {data.filtered.map((entry) => (
                        <FeedbackItem key={entry.id} entry={entry} filter={getFeedbackFilter(entry) ?? "spam"} />
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
