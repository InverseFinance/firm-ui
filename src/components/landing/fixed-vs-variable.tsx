"use client";

import { useMemo, useState } from "react";
import dynamic from "next/dynamic";
import { CalendarDays } from "lucide-react";
import { useRateHistory } from "@/hooks/use-rate-history";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const RateRaceScene = dynamic(() => import("./rate-race-scene"), {
  ssr: false,
  loading: () => null,
});

const DAY = 86_400_000;
const startOfUtcDay = (ms: number) => Math.floor(ms / DAY) * DAY;
const toInputValue = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const fromInputValue = (v: string) => Date.parse(`${v}T00:00:00Z`);
const fmt = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

const PRESETS = [
  { days: 30, label: "1M" },
  { days: 90, label: "3M" },
  { days: 180, label: "6M" },
  { days: 365, label: "1Y" },
];

export function FixedVsVariable() {
  const now = startOfUtcDay(Date.now());
  // default reference start: 180 days ago
  const [startMs, setStartMs] = useState(() => now - 180 * DAY);

  const { data, minMs, isLoading, isError } = useRateHistory(startMs);

  // calendar bounds: from the earliest data we have, up to a week ago (need a span)
  const minStart = minMs ?? now - 365 * DAY;
  const maxStart = now - 7 * DAY;
  const activeDays = Math.round((now - startMs) / DAY);

  const range = useMemo(
    () => (data.length ? `${fmt(data[0].t)} → ${fmt(data[data.length - 1].t)}` : null),
    [data],
  );

  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Stop sweating variable rates</h2>
        <p className="mt-3 text-muted-foreground">
          Real history: Aave&apos;s variable USDC borrow APY versus the rate you&apos;d have locked by holding
          DBR. Variable rates spike when you least expect it — DBR keeps yours fixed.
        </p>
      </div>

      {/* date controls */}
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <div className="inline-flex items-center rounded-full border border-border/60 bg-muted/40 p-0.5">
          {PRESETS.map((p) => {
            const active = activeDays === p.days;
            return (
              <button
                key={p.days}
                type="button"
                onClick={() => setStartMs(now - p.days * DAY)}
                className={cn(
                  "rounded-full px-3 py-1 text-xs font-medium transition-colors",
                  active ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <label className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-background/60 px-3 py-1.5 text-sm">
          <CalendarDays className="size-4 text-muted-foreground" />
          <span className="text-muted-foreground">Since</span>
          <input
            type="date"
            value={toInputValue(startMs)}
            min={toInputValue(minStart)}
            max={toInputValue(maxStart)}
            onChange={(e) => {
              if (!e.target.value) return;
              const ms = fromInputValue(e.target.value);
              if (!isNaN(ms)) setStartMs(Math.min(maxStart, Math.max(minStart, startOfUtcDay(ms))));
            }}
            className="bg-transparent text-sm tabular-nums outline-none [color-scheme:dark]"
          />
        </label>
      </div>

      <div className="relative mt-6 overflow-hidden rounded-3xl border border-border/60 bg-card/40">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[40rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="h-[340px] sm:h-[440px]">
          {isLoading ? (
            <div className="flex h-full items-center justify-center p-6">
              <Skeleton className="h-full w-full rounded-2xl" />
            </div>
          ) : isError ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              Couldn&apos;t load the rate history right now. Please try again later.
            </div>
          ) : data.length < 2 ? (
            <div className="flex h-full items-center justify-center px-6 text-center text-sm text-muted-foreground">
              No rate data for this range — try an earlier start date.
            </div>
          ) : (
            <RateRaceScene data={data} />
          )}
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="h-1 w-7 rounded-full bg-[#10b981]" />
          Fixed rate with DBR <span aria-hidden>😎</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-1 w-7 rounded-full bg-[#f59e0b]" />
          Aave variable rate <span aria-hidden>😎 → 😟 → 😨 → 💀</span>
        </span>
        {range && <span className="text-xs text-muted-foreground tabular-nums">{range}</span>}
      </div>
    </section>
  );
}
