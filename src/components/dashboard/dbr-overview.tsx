"use client";

import { Flame, Wallet, CalendarClock, AlertTriangle, Coins, TrendingDown } from "lucide-react";
import { useAccountDbr } from "@/hooks/use-account-position";
import { useDbrPrice } from "@/hooks/use-markets";
import { Card } from "@/components/ui/card";
import { DbrReminder, DbrReminderCallout } from "@/components/markets/dbr-reminder";
import { cn } from "@/lib/utils";
import { formatDollar, formatDate, formatRelativeDays, shortenNumber } from "@/lib/format";

function runwayTone(days: number): { bar: string; text: string; label: string } {
  if (!isFinite(days)) return { bar: "bg-muted-foreground/40", text: "text-muted-foreground", label: "No active burn" };
  if (days <= 0) return { bar: "bg-destructive", text: "text-destructive", label: "Depleted, in deficit" };
  if (days < 30) return { bar: "bg-destructive", text: "text-destructive", label: "Critical" };
  if (days < 90) return { bar: "bg-amber-500", text: "text-amber-500", label: "Low" };
  if (days < 180) return { bar: "bg-yellow-500", text: "text-yellow-500", label: "Moderate" };
  return { bar: "bg-success", text: "text-success", label: "Healthy" };
}

function Metric({
  icon: Icon,
  label,
  value,
  sub,
  tone,
}: {
  icon: typeof Flame;
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="flex flex-col gap-1 rounded-lg border border-border/60 bg-background/40 p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <Icon className="size-3.5" />
        {label}
      </div>
      <div className={cn("text-xl font-semibold tabular-nums", tone)}>{value}</div>
      {sub !== undefined && <div className="text-xs text-muted-foreground tabular-nums">{sub}</div>}
    </div>
  );
}

/** Detailed DBR situation for a connected wallet: balance, burn, runway, deficit. */
export function DbrOverview() {
  const dbr = useAccountDbr();
  const dbrPrice = useDbrPrice();
  const priceUsd = dbrPrice?.priceUsd ?? 0;

  const inDeficit = dbr.balance < 0;
  const hasDebt = dbr.debt > 0;
  const tone = runwayTone(dbr.daysLeft);
  // depletionPerc is daysLeft/365 capped to 100; clamp for the bar
  const barPct = Math.max(0, Math.min(100, isFinite(dbr.daysLeft) ? (dbr.daysLeft / 365) * 100 : 100));

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">Your DBR position</h2>
          <p className="text-sm text-muted-foreground">
            DBR is burned continuously while you hold debt. Keep a runway to lock your rate.
          </p>
        </div>
        <span
          className={cn(
            "rounded-full px-3 py-1 text-xs font-semibold",
            inDeficit ? "bg-destructive/15 text-destructive" : `bg-secondary ${tone.text}`,
          )}
        >
          {tone.label}
        </span>
      </div>

      {inDeficit && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            Your DBR balance is negative. Borrowing has overdrawn your rights, anyone can force-replenish
            your DBR at a premium, raising your debt. Buy DBR now to clear the deficit.
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          icon={Wallet}
          label="DBR balance"
          value={shortenNumber(dbr.balance, 2)}
          sub={priceUsd > 0 ? `≈ ${formatDollar(dbr.balance * priceUsd, 2)}` : undefined}
          tone={inDeficit ? "text-destructive" : undefined}
        />
        <Metric
          icon={Coins}
          label="Total debt"
          value={`${shortenNumber(dbr.debt, 2)} DOLA`}
          sub={hasDebt ? "across all markets" : "not borrowing"}
        />
        <Metric
          icon={Flame}
          label="Burn rate"
          value={hasDebt ? `${shortenNumber(dbr.dailyBurn, 3)}/day` : "—"}
          sub={hasDebt ? `${shortenNumber(dbr.monthlyBurn, 2)} DBR / month` : undefined}
        />
        <Metric
          icon={CalendarClock}
          label="Runway"
          value={
            !hasDebt ? "∞" : !isFinite(dbr.daysLeft) ? "∞" : `${formatRelativeDays(dbr.daysLeft)}`
          }
          sub={
            hasDebt && dbr.expiryTimestamp ? (
              <>
                until{" "}
                <DbrReminder expiryTimestamp={dbr.expiryTimestamp} label={formatDate(dbr.expiryTimestamp)} />
              </>
            ) : undefined
          }
          tone={tone.text}
        />
      </div>

      {hasDebt && isFinite(dbr.daysLeft) && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <TrendingDown className="size-3.5" /> DBR depletion
            </span>
            <span className="tabular-nums">{barPct.toFixed(0)}% of a year covered</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
            <div className={cn("h-full rounded-full transition-all", tone.bar)} style={{ width: `${barPct}%` }} />
          </div>
        </div>
      )}

      {hasDebt && <DbrReminderCallout expiryTimestamp={dbr.expiryTimestamp} />}
    </Card>
  );
}
