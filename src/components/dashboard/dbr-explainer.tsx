"use client";

import { Coins, Clock, ShieldCheck, Flame } from "lucide-react";
import { useDbrPrice } from "@/hooks/use-markets";
import { Card } from "@/components/ui/card";
import { formatPercent } from "@/lib/format";

const POINTS = [
  {
    icon: Coins,
    title: "1 DBR = 1 DOLA borrowed for 1 year",
    body: "DOLA Borrowing Rights are pre-paid interest. Holding one DBR lets you borrow one DOLA for a year at a fixed cost — no variable-rate surprises.",
  },
  {
    icon: Flame,
    title: "It burns as you borrow",
    body: "While you carry debt, DBR is spent continuously in proportion to it. Borrow 1,000 DOLA and you burn ~1,000 DBR per year (~2.74/day).",
  },
  {
    icon: Clock,
    title: "Your balance is your runway",
    body: "Your DBR balance divided by your burn rate is how long your rate stays locked. Top it up any time to extend that runway.",
  },
  {
    icon: ShieldCheck,
    title: "Don't let it hit zero",
    body: "If DBR runs out your balance goes negative (a deficit) and anyone can replenish it for you at a premium added to your debt. Keep a buffer.",
  },
];

/** Educational primer on DBR and its relationship to loans — for newcomers. */
export function DbrExplainer() {
  const dbr = useDbrPrice();
  const fixedRate = (dbr?.priceUsd ?? 0) * 100;

  return (
    <Card className="space-y-5 p-6">
      <div className="space-y-1">
        <h2 className="text-lg font-semibold">What is DBR?</h2>
        <p className="text-sm text-muted-foreground">
          DBR is how FiRM keeps your borrow rate fixed. Here&apos;s the mental model.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {POINTS.map((p) => (
          <div key={p.title} className="flex gap-3 rounded-lg border border-border/60 bg-background/40 p-4">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <p.icon className="size-4.5" />
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-semibold">{p.title}</div>
              <p className="text-xs leading-relaxed text-muted-foreground">{p.body}</p>
            </div>
          </div>
        ))}
      </div>

      {fixedRate > 0 && (
        <div className="rounded-lg bg-primary/5 px-4 py-3 text-sm text-muted-foreground">
          At today&apos;s DBR price, borrowing costs roughly{" "}
          <span className="font-semibold text-primary">{formatPercent(fixedRate)}</span> per year — fixed for as
          long as your DBR lasts.
        </div>
      )}
    </Card>
  );
}
