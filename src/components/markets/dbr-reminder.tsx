"use client";

import { useEffect, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { ArrowUpRight, CalendarPlus, ChevronDown, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { downloadIcs, googleCalendarUrl, outlookUrl, type AllDayEvent } from "@/lib/calendar";
import { formatDate, shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * The reminder: an all-day event on the day the account's DBR runs out at its
 * current burn, alerting a week and a day before where the calendar takes alerts
 * (.ics). One per account, so a newer .ics replaces the older one.
 */
function dbrReminderEvent(expiryTimestamp: number, account?: string): AllDayEvent {
  const url = `${window.location.origin}/my-credits`;
  return {
    uid: `firm-dbr-reminder-${account?.toLowerCase() ?? "account"}@inverse.finance`,
    title: "FiRM: your DBR runs out",
    description: [
      // the address as the wallet shows it, not the app's name for it
      `At your current debt, your DBR (DOLA Borrowing Rights)${account ? ` for ${shortAddress(account, 4, false)}` : ""} runs out on this day (as of ${formatDate(Date.now())}).`,
      "Buy DBR before then: past it, anyone can force-replenish your DBR at a premium price, which is added to your debt.",
      "This date moves when your debt or DBR balance changes: set a new reminder then.",
      `Buy DBR: ${url}`,
    ].join("\n\n"),
    url,
    day: new Date(expiryTimestamp),
    alertDaysBefore: [7, 1],
  };
}

const openTab = (url: string) => window.open(url, "_blank", "noopener,noreferrer");

/** Only a date still ahead makes a reminder. */
const isAhead = (expiryTimestamp: number | null): expiryTimestamp is number =>
  !!expiryTimestamp && expiryTimestamp > Date.now();

/** The calendar choices, opened by the trigger the place shows (the only child). */
function ReminderMenu({ expiryTimestamp, children }: { expiryTimestamp: number; children: React.ReactNode }) {
  const { address } = useAccount();
  const event = () => dbrReminderEvent(expiryTimestamp, address);
  const linkIcon = <ArrowUpRight className="ml-auto size-3.5 text-muted-foreground" />;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[14rem]">
        <DropdownMenuLabel>Remind me before it runs out</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => openTab(googleCalendarUrl(event()))}>
          Google Calendar {linkIcon}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openTab(outlookUrl(event(), "outlook.live.com"))}>
          Outlook.com {linkIcon}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openTab(outlookUrl(event(), "outlook.office.com"))}>
          Microsoft 365 {linkIcon}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => downloadIcs(event(), "firm-dbr-reminder.ics")}>
          Apple Calendar & others (.ics)
          <Download className="ml-auto size-3.5 text-muted-foreground" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The calendar icon. With `ring`, it rings once when it first comes fully into view, to get noticed. */
function CalendarIcon({ ring = false, className }: { ring?: boolean; className?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  const [ringing, setRinging] = useState(false);
  useEffect(() => {
    const icon = ref.current;
    if (!ring || !icon) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        setRinging(true);
        observer.disconnect();
      },
      { threshold: 1 },
    );
    observer.observe(icon);
    return () => observer.disconnect();
  }, [ring]);
  return <CalendarPlus ref={ref} className={cn("shrink-0", ringing && "calendar-ring", className)} />;
}

/**
 * A DBR depletion date that adds itself to the user's calendar, as a reminder to
 * buy DBR before then (the legacy app's DBR reminder). Just the date once it's past.
 */
export function DbrReminder({
  expiryTimestamp,
  label,
  nudge = false,
  className,
}: {
  expiryTimestamp: number | null;
  /** the date as the place shows it */
  label: string;
  /** ring the calendar icon once, where the date alone is easy to miss */
  nudge?: boolean;
  className?: string;
}) {
  if (!isAhead(expiryTimestamp)) return <>{label}</>;
  return (
    <ReminderMenu expiryTimestamp={expiryTimestamp}>
      <button
        type="button"
        title="Add a reminder to your calendar"
        className={cn(
          "inline-flex cursor-pointer items-center gap-1 rounded-sm underline decoration-muted-foreground/50 decoration-dotted underline-offset-4 outline-none transition-colors",
          "hover:text-primary focus-visible:ring-2 focus-visible:ring-ring/60 data-[state=open]:text-primary",
          className,
        )}
      >
        {label}
        <CalendarIcon ring={nudge} className="size-3.5" />
      </button>
    </ReminderMenu>
  );
}

/**
 * The reminder made prominent, for the DBR page: when the DBR runs out, and a
 * button to put it in the calendar. Nothing once that's past (the page shows the deficit).
 */
export function DbrReminderCallout({
  expiryTimestamp,
  className,
}: {
  expiryTimestamp: number | null;
  className?: string;
}) {
  if (!isAhead(expiryTimestamp)) return null;
  return (
    <div
      className={cn(
        "flex flex-col gap-4 rounded-lg border border-primary/25 bg-primary/[0.06] p-4 sm:flex-row sm:items-center",
        className,
      )}
    >
      <div className="flex flex-1 items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
          <CalendarIcon ring className="size-4.5" />
        </span>
        <div className="space-y-0.5">
          <p className="text-sm font-medium">Get reminded before your DBR runs out</p>
          <p className="text-xs text-muted-foreground">
            At your current debt, it runs out on {formatDate(expiryTimestamp)}. Add it to your calendar and top up
            before then, to avoid a costly forced replenishment.
          </p>
        </div>
      </div>
      <ReminderMenu expiryTimestamp={expiryTimestamp}>
        <Button className="group w-full shrink-0 sm:w-auto">
          Add to calendar
          <ChevronDown className="opacity-70 transition-transform group-data-[state=open]:rotate-180" />
        </Button>
      </ReminderMenu>
    </div>
  );
}
