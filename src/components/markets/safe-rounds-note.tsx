"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import { shortenNumber, smartShortNumber } from "@/lib/format";
import { aggregatorName, safeSwapExpiry, type SafeLeveragePlan } from "@/lib/firm-safe-leverage";

// a small amount by its significant digits (0.00042 BTC is worth telling apart from 0)
const formatAmount = (value: number) => (value >= 1 ? smartShortNumber(value, 2) : String(Number(value.toPrecision(2))));

/**
 * How a Safe's leverage goes out (lib/firm-safe-leverage): its rounds in one Safe
 * transaction, sized and simulated on the chain, or why it can't. With swaps: how
 * long their quotes last, and what they give over what the batch uses.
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
  const rounds = plan?.rounds ?? 0;
  const swap = isLoading ? undefined : plan?.swap;
  const kind =
    direction === "up"
      ? swap
        ? "borrow, swap & deposit"
        : "borrow & deposit"
      : swap
        ? "withdraw, swap & repay"
        : "withdraw & repay";
  // how long its swap quotes last once it's proposed, to the minute
  const minutes = swap ? Math.max(1, Math.round((safeSwapExpiry(swap) - swap.quotedAt) / 60)) : 0;
  return (
    <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
      <div>
        {isLoading || !plan ? (
          "Sizing the Safe's rounds…"
        ) : (
          <>
            <span className="font-semibold text-foreground">
              {rounds} {kind} round{rounds > 1 ? "s" : ""}
            </span>
            {swap ? ` through ${aggregatorName(swap.aggregator)}` : ""}, all in one Safe transaction
            {plan.gas ? ` (≈ ${shortenNumber(Number(plan.gas), 1)} gas)` : ""}: a Safe can&apos;t sign the leverage
            engine&apos;s permit.
          </>
        )}{" "}
        {swap ? (
          <>
            Its swap quotes last{" "}
            <span className="font-semibold text-foreground">
              {minutes} minute{minutes > 1 ? "s" : ""}
            </span>{" "}
            once it&apos;s proposed: have it signed and executed by then. If it isn&apos;t, or prices move past the
            slippage before, it reverts, costing only gas.
            {swap.idle > 0 &&
              ` About ${formatAmount(swap.idle)} ${swap.idleSymbol}, what the swaps give over what the batch uses, stays in your Safe${direction === "up" ? ": deposit it afterwards" : ""}.`}
          </>
        ) : (
          <>
            The amounts are set when it&apos;s proposed: if prices move past the slippage before it&apos;s executed, it
            reverts, costing only gas.
          </>
        )}
      </div>
    </div>
  );
}
