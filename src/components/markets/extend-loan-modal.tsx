"use client";

import { useState } from "react";
import { CalendarPlus, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImpactRow } from "@/components/markets/leverage-controls";
import { PositionSummary } from "@/components/markets/position-summary";
import { useDbrApprox } from "@/hooks/use-dbr-approx";
import { useAccountDbr } from "@/hooks/use-account-position";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { txExtendLoan } from "@/lib/firm-tx";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { FirmMarket, FirmPosition } from "@/types/firm";

const PRESETS = [
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 180, label: "6 months" },
  { days: 365, label: "12 months" },
];

/** Preview + confirm buying DBR runway for the existing debt (cost borrowed). */
export function ExtendLoanModal({
  market,
  position,
  open,
  onOpenChange,
  onDone,
}: {
  market: FirmMarket;
  position: FirmPosition;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const accountDbr = useAccountDbr();
  const [durationDays, setDurationDays] = useState(90);

  const debt = position.debt;
  const { approx, isLoading, isError } = useDbrApprox(
    debt > 0 ? debt.toFixed(4) : "",
    durationDays,
    open && debt > 0,
  );

  const { run, isPending } = useFirmAction(() => {
    onDone();
    onOpenChange(false);
  });

  const dbrNeeded = approx?.dbrNeededNum ?? 0;
  const dbrCost = approx?.dolaForDbrNum ?? 0; // DOLA added to debt
  const quoting = isLoading || !approx;
  const canSubmit = !isPending && !quoting && durationDays > 0 && !isError;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <CalendarPlus className="size-4" />
            </span>
            Extend your loan
          </DialogTitle>
          <DialogDescription>
            Buy DBR to cover your {shortenNumber(debt, 2)} DOLA debt for the chosen duration — the cost is
            borrowed and added to your debt, all in one transaction.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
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

          <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-4">
            <ImpactRow label="DBR to buy" value={`≈ ${shortenNumber(dbrNeeded, 2)} DBR`} loading={quoting} />
            <ImpactRow
              label="Cost (added to your debt)"
              value={`≈ ${shortenNumber(dbrCost, 2)} DOLA`}
              loading={quoting}
            />
          </div>

          <PositionSummary
            market={market}
            position={position}
            depositsDelta={0}
            debtDelta={dbrCost}
            accountDbr={accountDbr}
            dbrBalanceDelta={dbrNeeded}
          />

          {isError && !approx && (
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
              Could not estimate the DBR cost.
            </p>
          )}

          <Button
            className="w-full"
            size="lg"
            disabled={!canSubmit}
            onClick={() => run("Extend loan", () => txExtendLoan(market, debt, durationDays))}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Confirming…
              </>
            ) : quoting ? (
              "Estimating…"
            ) : (
              "Confirm — extend loan"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
