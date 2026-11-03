"use client";

import { AlertTriangle, Flame } from "lucide-react";
import { Card } from "@/components/ui/card";
import { DbrReminder } from "@/components/markets/dbr-reminder";
import { cn } from "@/lib/utils";
import { shortenNumber } from "@/lib/format";
import type { AccountDBR } from "@/types/firm";

/** The account's DBR balance against its burn, and when it runs out. Nothing to show without debt. */
export function DbrRunwayCard({ dbr }: { dbr: AccountDBR }) {
  if (dbr.debt <= 0) return null;

  // out of DBR: has debt but the balance (and therefore runway) is depleted
  const outOfDbr = dbr.balance <= 0;
  const runwayDanger = outOfDbr || (isFinite(dbr.daysLeft) && dbr.daysLeft < 30);

  return (
    <Card
      className={cn(
        "space-y-3 p-4",
        runwayDanger
          ? "border-destructive/50"
          : "border-primary/25 shadow-[0_0_24px_-16px_var(--color-primary)]",
      )}
    >
      {/* one row from md: below, four columns leave the depletion date (and its calendar icon) no room */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-2 text-sm font-medium">
          <span
            className={cn(
              "flex size-7 items-center justify-center rounded-lg",
              runwayDanger ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-primary",
            )}
          >
            <Flame className="size-4" />
          </span>
          My DBR Runway
        </div>
        <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm md:grid-cols-4">
          <div>
            <div className="text-xs text-muted-foreground">Balance</div>
            <div className="tabular-nums font-medium">{shortenNumber(dbr.balance, 2)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Monthly burn</div>
            <div className="tabular-nums font-medium">{shortenNumber(dbr.monthlyBurn, 2)}</div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Runway</div>
            <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
              {isFinite(dbr.daysLeft) ? `${Math.floor(dbr.daysLeft)} days` : "∞"}
            </div>
          </div>
          <div>
            <div className="text-xs text-muted-foreground">Depletion</div>
            <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
              {dbr.expiryTimestamp ? (
                <DbrReminder
                  expiryTimestamp={dbr.expiryTimestamp}
                  label={new Date(dbr.expiryTimestamp).toLocaleDateString()}
                  nudge
                />
              ) : (
                "—"
              )}
            </div>
          </div>
        </div>
      </div>
      {/* runway gauge: full bar = 1 year of DBR */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn("h-full rounded-full", runwayDanger ? "bg-destructive" : "bg-primary")}
          style={{
            width: `${Math.min(100, Math.max(2, (dbr.daysLeft / 365) * 100)).toFixed(1)}%`,
          }}
        />
      </div>

      {outOfDbr && (
        <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            You are out of DBR, please top-up your balance otherwise the daily cost is 0.15% of your debt.
          </span>
        </div>
      )}
    </Card>
  );
}
