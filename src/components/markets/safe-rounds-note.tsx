"use client";

import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { smartShortNumber } from "@/lib/format";
import { aggregatorsName, safeSwapExpiry, type SafeLeveragePlan } from "@/lib/firm-safe-leverage";

// a small amount by its significant digits (0.00042 BTC is worth telling apart from 0)
const formatAmount = (value: number) => (value >= 1 ? smartShortNumber(value, 2) : String(Number(value.toPrecision(2))));

/**
 * How a Safe's leverage goes out (lib/firm-safe-leverage): its rounds, batched in
 * one Safe transaction, or why it can't. With swaps: how long their quotes last,
 * and what they give over what the batch uses, left in the Safe.
 */
export function SafeRoundsNote({
  direction,
  plan,
  error,
  isLoading,
}: {
  direction: "up" | "down";
  plan?: SafeLeveragePlan;
  error?: string;
  isLoading: boolean;
}) {
  if (error) {
    return (
      <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        <div>{error}</div>
      </div>
    );
  }
  const swap = isLoading ? undefined : plan?.swap;
  // how long its swap quotes last once it's proposed, to the minute
  const minutes = swap ? Math.max(1, Math.round((safeSwapExpiry(swap) - swap.quotedAt) / 60)) : 0;
  const sizing = isLoading || !plan;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
      {sizing ? (
        <Loader2 aria-hidden className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
      ) : (
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
      )}
      {sizing ? (
        <div>Sizing the Safe&apos;s looping rounds…</div>
      ) : (
        <div>
          <span className="font-semibold text-foreground">Note:</span>
          {" Safe multisigs loop via batched transactions instead of using the ALE ("}
          {`${plan.rounds} round${plan.rounds > 1 ? "s" : ""}`}
          {swap ? ` through ${aggregatorsName(swap.aggregators)}` : ""}
          {plan.gas ? `, ≈ ${smartShortNumber(Number(plan.gas), 1)} gas` : ""}
          {")."}
          {swap && (
            <>
              {" Execute it within "}
              <span className="font-semibold text-foreground">
                {minutes} minute{minutes > 1 ? "s" : ""}
              </span>
              {" of proposing it: its swap quotes expire then."}
              {swap.idle > 0 &&
                ` About ${formatAmount(swap.idle)} ${swap.idleSymbol} stays in your Safe${direction === "up" && swap.idleDepositable ? ": deposit it afterwards" : ""}.`}
            </>
          )}
        </div>
      )}
    </div>
  );
}
