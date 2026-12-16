"use client";

import { useState } from "react";
import { formatUnits } from "viem";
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
import { ALE_V6 } from "@/config/addresses";
import { useMultisig } from "@/hooks/use-multisig";
import { useSafeDbrCost } from "@/hooks/use-ale";
import { useDbrApprox } from "@/hooks/use-dbr-approx";
import { useDbrPrice } from "@/hooks/use-markets";
import { useAccountDbr } from "@/hooks/use-account-position";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { txExtendLoan } from "@/lib/firm-tx";
import { formatPercent, shortenNumber } from "@/lib/format";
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
    debt > 0 ? formatUnits(position.debtRaw, 18) : "",
    durationDays,
    open && debt > 0,
  );

  const { run, isPending } = useFirmAction(() => {
    onDone();
    onOpenChange(false);
  });

  const { canSignPermits, hasCode, isWhitelisted } = useMultisig(market.borrowController);
  const blocked = !!ALE_V6 && hasCode && (canSignPermits || !isWhitelisted);
  const safeDbr = useSafeDbrCost(!canSignPermits && open ? approx?.minDbr : undefined);
  const dbrNeeded = (safeDbr.aero ? approx?.minDbrNum : approx?.dbrNeededNum) ?? 0;
  const dbrCost = approx?.dolaForDbrNum ?? 0; // DOLA added to debt
  const quoting = isLoading || !approx;

  // The rate this purchase locks in, same identity as the Get DBR card: a DBR is
  // the right to borrow 1 DOLA for a year, so the DOLA paid per DBR *is* the
  // annual rate. It's the two rows below this one divided into each other.
  // Extending a large loan buys a lot of DBR at once, which moves the pool price
  // and fills at a worse rate — that shows up here.
  const dbrPrice = useDbrPrice(open);
  const spotRatePerc = (dbrPrice?.priceDola ?? 0) * 100;
  const spend = safeDbr.aero ? safeDbr.spend : dbrCost;
  const lockedRatePerc = dbrNeeded > 0 && spend ? (spend / dbrNeeded) * 100 : null;

  // tint once the fill drifts meaningfully above the spot rate
  const rateTone =
    lockedRatePerc == null || spotRatePerc <= 0
      ? undefined
      : lockedRatePerc > spotRatePerc * 1.25
        ? "text-destructive"
        : lockedRatePerc > spotRatePerc * 1.05
          ? "text-amber-500"
          : undefined;
  const canSubmit = !blocked && !isPending && !quoting && durationDays > 0 && !isError;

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
            Buy DBR to cover your {shortenNumber(debt, 2)} DOLA debt for the chosen duration, the cost is
            borrowed and added to your debt, all in one transaction. While a convenient solution, please note this does not use an aggregator and you might find a better rate using one especially for large sizes.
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
            <ImpactRow
              label="Fixed borrow rate locked in"
              value={lockedRatePerc == null ? "—" : `~${formatPercent(lockedRatePerc)}`}
              valueClassName={rateTone}
              loading={quoting}
            />
            <ImpactRow label="DBR to buy" value={`≈ ${shortenNumber(dbrNeeded, 2)} DBR`} loading={quoting} />
            <ImpactRow
              label={safeDbr.aero ? "Borrowed for DBR (max spend)" : "Cost (added to your debt)"}
              value={`≈ ${shortenNumber(dbrCost, 2)} DOLA`}
              loading={quoting}
            />
            {safeDbr.spend !== undefined && (
              <ImpactRow label="Expected spend" value={`≈ ${shortenNumber(safeDbr.spend, 4)} DOLA`} />
            )}
            {safeDbr.aero && (
              <p className="text-xs text-muted-foreground">Any unspent DOLA stays in your Safe and is still owed.</p>
            )}
          </div>

          <PositionSummary
            market={market}
            position={position}
            depositsDelta={0}
            debtDelta={dbrCost}
            accountDbr={accountDbr}
            dbrBalanceDelta={dbrNeeded}
          />

          {blocked && (
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
              This wallet can extend the loan by buying DBR directly.
            </p>
          )}
          {isError && !approx && (
            <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
              Could not estimate the DBR cost.
            </p>
          )}

          <Button
            className="w-full"
            size="lg"
            disabled={!canSubmit}
            onClick={() => run("Extend loan", () => txExtendLoan(market, position.debtRaw, durationDays))}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Confirming…
              </>
            ) : quoting ? (
              "Estimating…"
            ) : (
              "Confirm: extend loan"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
