"use client";

import { AlertTriangle, Loader2, ShieldCheck } from "lucide-react";
import { smartShortNumber } from "@/lib/format";
import { aggregatorsName, safeSwapExpiry, type SafeLeveragePlan, type SafeSwapInfo } from "@/lib/firm-safe-leverage";

// a small amount by its significant digits (0.00042 BTC is worth telling apart from 0)
const formatAmount = (value: number) => (value >= 1 ? smartShortNumber(value, 2) : String(Number(value.toPrecision(2))));

/** What the batch leaves in the Safe: the swaps' surplus, and what the conversions' margins leave. */
function staysInSafe(swap: SafeSwapInfo, direction: "up" | "down"): string {
  const amounts = [...(swap.idle > 0 ? [{ amount: swap.idle, symbol: swap.idleSymbol }] : []), ...(swap.leftovers ?? [])].map(
    ({ amount, symbol }) => `${formatAmount(amount)} ${symbol}`,
  );
  if (!amounts.length) return "";
  const list = amounts.length > 1 ? `${amounts.slice(0, -1).join(", ")} and ${amounts[amounts.length - 1]}` : amounts[0];
  // the swaps' surplus alone, which the form takes as a deposit
  const depositIt = direction === "up" && swap.idleDepositable && swap.idle > 0 && amounts.length === 1;
  return ` About ${list} ${amounts.length > 1 ? "stay" : "stays"} in your Safe${depositIt ? ": deposit it afterwards" : ""}.`;
}

/**
 * How a Safe's leverage goes out (lib/firm-safe-leverage): its rounds, batched in
 * one Safe transaction, or why it can't. With swaps: how long their quotes last,
 * and what's left in the Safe (what they give over what the batch uses, and what
 * converting to or from a vault's underlying leaves).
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
              {staysInSafe(swap, direction)}
            </>
          )}
        </div>
      )}
    </div>
  );
}
