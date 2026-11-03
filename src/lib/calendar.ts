// "Add to calendar" for an all-day reminder: links that open Google Calendar or
// Outlook with the event filled in, or an .ics file for Apple Calendar and any
// other calendar app. The formats follow add-to-calendar-button, which the legacy
// app used for its DBR reminder.

export type AllDayEvent = {
  /** the same for every version of a reminder, so importing a newer .ics replaces the older one */
  uid: string;
  title: string;
  description: string;
  /** the page to act on, shown as the event's location */
  url: string;
  /** the event's day, in the user's time zone */
  day: Date;
  /** .ics only (the links can't set alerts): alerts this many days before, at 9:00 */
  alertDaysBefore?: number[];
};

const pad = (n: number) => String(n).padStart(2, "0");
// the day in the user's time zone, as 20261122 or 2026-11-22
const ymd = (day: Date, separator = "") =>
  [day.getFullYear(), pad(day.getMonth() + 1), pad(day.getDate())].join(separator);
// an all-day event ends the next day (exclusive)
const nextDay = (day: Date) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);

// spaces as %20: not every calendar reads "+" as one
const query = (params: Record<string, string>) =>
  Object.entries(params)
    .map(([key, value]) => `${key}=${encodeURIComponent(value)}`)
    .join("&");

const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

export function googleCalendarUrl(event: AllDayEvent): string {
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&${query({
    text: event.title,
    dates: `${ymd(event.day)}/${ymd(nextDay(event.day))}`,
    details: event.description,
    location: event.url,
  })}`;
}

/** Outlook.com (outlook.live.com) or Microsoft 365 (outlook.office.com). */
export function outlookUrl(event: AllDayEvent, host: "outlook.live.com" | "outlook.office.com"): string {
  // its compose page on a computer; on a phone its deeplink, which takes the same day as the end
  const mobile = isMobile();
  const path = mobile
    ? "/calendar/0/deeplink/compose?path=%2Fcalendar%2Faction%2Fcompose&rru=addevent"
    : "/calendar/action/compose?rru=addevent";
  return `https://${host}${path}&${query({
    startdt: ymd(event.day, "-"),
    enddt: ymd(mobile ? event.day : nextDay(event.day), "-"),
    allday: "true",
    subject: event.title,
    location: event.url,
    body: event.description,
  })}`;
}

// RFC 5545 text values: escaped, and lines folded at 75 octets
const escapeText = (text: string) =>
  text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

function fold(line: string): string {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let octets = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (octets + size > 75) {
      lines.push(current);
      // a continuation line starts with a space, which counts
      current = ` ${char}`;
      octets = 1 + size;
    } else {
      current += char;
      octets += size;
    }
  }
  lines.push(current);
  return lines.join("\r\n");
}

const icsStamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export function icsFile(event: AllDayEvent): string {
  const now = new Date();
  // 9:00 that many days before; the all-day event starts at 0:00, hence 15 hours short of whole days
  const alarms = (event.alertDaysBefore ?? [])
    .filter((days) => days > 0 && new Date(event.day.getFullYear(), event.day.getMonth(), event.day.getDate() - days, 9) > now)
    .flatMap((days) => [
      "BEGIN:VALARM",
      "ACTION:DISPLAY",
      `DESCRIPTION:${escapeText(event.title)}`,
      `TRIGGER:-P${days > 1 ? `${days - 1}D` : ""}T15H`,
      "END:VALARM",
    ]);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Inverse Finance//FiRM//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${icsStamp(now)}`,
    // higher for a newer version of the same reminder, which then replaces the older one
    `SEQUENCE:${Math.floor(now.getTime() / 60_000)}`,
    `DTSTART;VALUE=DATE:${ymd(event.day)}`,
    `DTEND;VALUE=DATE:${ymd(nextDay(event.day))}`,
    `SUMMARY:${escapeText(event.title)}`,
    `DESCRIPTION:${escapeText(event.description)}`,
    `LOCATION:${escapeText(event.url)}`,
    `URL:${event.url}`,
    // a reminder, not a busy day
    "TRANSP:TRANSPARENT",
    ...alarms,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

/** Saves the event as an .ics file, which the user's calendar app opens. */
export function downloadIcs(event: AllDayEvent, filename: string) {
  const link = document.createElement("a");
  link.href = `data:text/calendar;charset=utf-8,${encodeURIComponent(icsFile(event))}`;
  link.download = filename;
  link.rel = "noopener";
  // as add-to-calendar-button does: a phone's browser handles it in place
  link.target = isMobile() ? "_self" : "_blank";
  link.click();
}
