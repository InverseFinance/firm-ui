"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import { shortenNumber } from "@/lib/format";
import type { SafeLeveragePlan } from "@/lib/firm-safe-leverage";

/**
 * How a Safe's leverage goes out (lib/firm-safe-leverage): its rounds in one Safe
 * transaction, sized and simulated on the chain, or why it can't.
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
  return (
    <div className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
      <div>
        {isLoading || !plan ? (
          "Sizing the Safe's rounds…"
        ) : (
          <>
            <span className="font-semibold text-foreground">
              {rounds} {direction === "up" ? "borrow & deposit" : "withdraw & repay"} round{rounds > 1 ? "s" : ""}
            </span>
            , all in one Safe transaction{plan.gas ? ` (≈ ${shortenNumber(Number(plan.gas), 1)} gas)` : ""}: a Safe
            can&apos;t sign the leverage engine&apos;s permit.
          </>
        )}{" "}
        The amounts are set when it&apos;s proposed: if prices move past the slippage before it&apos;s executed, it
        reverts, costing only gas.
      </div>
    </div>
  );
}
