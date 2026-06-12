"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import type { FirmMarket, FirmPosition } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useDbrApprox } from "@/hooks/use-dbr-approx";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { txExtendLoan } from "@/lib/firm-tx";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const PRESETS = [
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 180, label: "6 months" },
  { days: 365, label: "12 months" },
];

/** Buy DBR runway for the existing debt of this market, paid by borrowing the cost. */
export function ExtendLoanCard({
  market,
  position,
  onDone,
}: {
  market: FirmMarket;
  position: FirmPosition;
  onDone: () => void;
}) {
  const [durationDays, setDurationDays] = useState(365);
  const { run, isPending } = useFirmAction(onDone);

  const debt = position.debt;
  const { approx, isLoading, isError } = useDbrApprox(
    debt > 0 ? debt.toFixed(4) : "",
    durationDays,
    debt > 0,
  );

  if (debt <= 0 || market.borrowPaused || market.isPhasingOut) return null;

  const canSubmit = !isPending && !isLoading && !!approx && durationDays > 0;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarPlus className="size-4 text-primary" />
          Extend your loan
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Buy DBR to cover your {shortenNumber(debt, 2)} DOLA debt for a chosen duration — the cost
          is borrowed and added to your debt, all in one transaction.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.days}
              type="button"
              onClick={() => setDurationDays(p.days)}
              className={cn(
                "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                durationDays === p.days
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {p.label}
            </button>
          ))}
          <div className="flex items-center gap-1.5">
            <Input
              inputMode="numeric"
              value={String(durationDays)}
              onChange={(e) => {
                const v = parseInt(e.target.value || "0", 10);
                if (!isNaN(v) && v >= 0 && v <= 3650) setDurationDays(v);
              }}
              className="h-7 w-20 px-2 text-xs tabular-nums"
            />
            <span className="text-xs text-muted-foreground">days</span>
          </div>
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <span>DBR to buy</span>
            <span className="tabular-nums">{isLoading ? "…" : `≈ ${shortenNumber(approx?.dbrNeededNum ?? 0, 2)} DBR`}</span>
          </div>
          <div className="flex justify-between">
            <span>Cost (added to your debt)</span>
            <span className="tabular-nums">{isLoading ? "…" : `≈ ${shortenNumber(approx?.dolaForDbrNum ?? 0, 2)} DOLA`}</span>
          </div>
        </div>
        {isError && !approx && (
          <p className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
            Could not estimate the DBR cost.
          </p>
        )}
        <Button
          className="w-full"
          disabled={!canSubmit}
          onClick={() => run("Extend loan", () => txExtendLoan(market, debt, durationDays))}
        >
          {isPending ? "Confirming…" : "Extend loan"}
        </Button>
      </CardContent>
    </Card>
  );
}
