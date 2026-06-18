"use client";

import dynamic from "next/dynamic";
import { useDbrPrice } from "@/hooks/use-markets";

const RateRaceScene = dynamic(() => import("./rate-race-scene"), {
  ssr: false,
  loading: () => null,
});

export function FixedVsVariable() {
  const dbr = useDbrPrice();
  const fixedPct = dbr ? dbr.priceDola * 100 : 4.15;

  return (
    <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
      <div className="mx-auto max-w-2xl text-center">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Stop sweating variable rates</h2>
        <p className="mt-3 text-muted-foreground">
          Variable borrow rates spike when you least expect it. Hold DBR and your rate stays locked. FiRM is ideal for long-term borrowing or leveraging yields and points.
        </p>
      </div>

      <div className="relative mt-10 overflow-hidden rounded-3xl border border-border/60 bg-card/40">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[40rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
        />
        <div className="h-[340px] sm:h-[440px]">
          <RateRaceScene fixedPct={fixedPct} />
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm">
        <span className="inline-flex items-center gap-2">
          <span className="h-1 w-7 rounded-full bg-[#10b981]" />
          Fixed rate with DBR <span aria-hidden>😎</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="h-1 w-7 rounded-full bg-[#f59e0b]" />
          Variable rate <span aria-hidden>😎 → 😟 → 😨 → 💀</span>
        </span>
      </div>
    </section>
  );
}
