"use client";

// Address field for choosing a delegate, with the top INV delegates offered as
// suggestions. Clicking the field opens the list; typing filters it by address
// or by the name we know for that address.
import { useEffect, useMemo, useRef, useState } from "react";
import { isAddress, type Address } from "viem";
import { Check, Loader2, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useTopDelegates, type Delegate } from "@/hooks/use-delegates";
import { namedAddress, shortAddress, smartShortNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Matches the panel's max-h-72, so we can tell whether it fits below the field. */
const LIST_MAX_HEIGHT = 288;

const sameAddress = (a?: string | null, b?: string | null) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

function matches(d: Delegate, query: string) {
  if (!query) return true;
  const q = query.toLowerCase();
  return d.address.toLowerCase().includes(q) || namedAddress(d.address).toLowerCase().includes(q);
}

export function DelegateInput({
  value,
  onChange,
  currentDelegate,
  placeholder = "New delegate address (0x…)",
  disabled,
}: {
  value: string;
  onChange: (value: string) => void;
  /** Marked as "Current" in the list so the user can see who they're on. */
  currentDelegate?: Address | null;
  placeholder?: string;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [placement, setPlacement] = useState<"bottom" | "top">("bottom");
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // only pay for the delegate list once the user actually opens the suggestions
  const [hasOpened, setHasOpened] = useState(false);
  const { delegates, recentProposals, isLoading, isError } = useTopDelegates(hasOpened);

  // A complete address typed by hand is an answer, not a search — don't keep
  // filtering against it once it resolves to nothing.
  const suggestions = useMemo(() => {
    const filtered = delegates.filter((d) => matches(d, value.trim()));
    return isAddress(value.trim()) && !filtered.length ? [] : filtered;
  }, [delegates, value]);

  useEffect(() => {
    setActive(0);
  }, [value, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // This card sits at the bottom of a panel, so the list often has no room
  // below the field — flip it above when that's the roomier side.
  useEffect(() => {
    if (!open) return;
    const decide = () => {
      const rect = wrapRef.current?.getBoundingClientRect();
      // a zero-height viewport means the layout hasn't settled — measuring it
      // would flip the list to a side it doesn't need to be on
      if (!rect || !window.innerHeight) return;
      const below = window.innerHeight - rect.bottom;
      setPlacement(below < LIST_MAX_HEIGHT && rect.top > below ? "top" : "bottom");
    };
    decide();
    const frame = requestAnimationFrame(decide); // re-measure once laid out
    window.addEventListener("resize", decide);
    window.addEventListener("scroll", decide, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", decide);
      window.removeEventListener("scroll", decide, true);
    };
  }, [open]);

  // keep the keyboard-highlighted row visible
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const show = () => {
    setHasOpened(true);
    setOpen(true);
  };

  const pick = (d: Delegate) => {
    onChange(d.address);
    setOpen(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return show();
      if (!suggestions.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + suggestions.length) % suggestions.length);
      return;
    }
    if (e.key === "Enter" && open && suggestions[active]) {
      e.preventDefault();
      pick(suggestions[active]);
    }
  };

  return (
    <div ref={wrapRef} className="relative flex-1">
      <Input
        role="combobox"
        aria-expanded={open}
        aria-controls="delegate-suggestions"
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.value);
          show();
        }}
        onFocus={show}
        onClick={show}
        onKeyDown={onKeyDown}
        className="font-mono text-xs"
      />

      {open && (
        <div
          id="delegate-suggestions"
          role="listbox"
          ref={listRef}
          className={cn(
            "absolute left-0 right-0 z-30 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg",
            placement === "top" ? "bottom-full mb-1" : "top-full mt-1",
          )}
        >
          <div className="sticky top-0 border-b border-border/60 bg-popover px-3 py-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
            {isLoading
              ? "Loading delegates…"
              : isError
                ? "Delegate list unavailable"
                : `Top delegates by voting power${value.trim() ? ` · ${suggestions.length} match${suggestions.length === 1 ? "" : "es"}` : ""}`}
          </div>

          {isLoading ? (
            <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Fetching the delegate list…
            </div>
          ) : suggestions.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">
              {isError
                ? "Couldn't load suggestions — you can still paste an address."
                : isAddress(value.trim())
                  ? "Not in the top 100 — that address still works."
                  : "No delegate matches that."}
            </p>
          ) : (
            suggestions.map((d, i) => {
              const name = namedAddress(d.address);
              const isCurrent = sameAddress(d.address, currentDelegate);
              return (
                <button
                  key={d.address}
                  type="button"
                  role="option"
                  aria-selected={sameAddress(d.address, value)}
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(d)}
                  className={cn(
                    "flex w-full items-center gap-3 px-3 py-2 text-left text-sm transition-colors",
                    i === active ? "bg-accent" : "hover:bg-accent/60",
                  )}
                >
                  <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-medium">{name || shortAddress(d.address, 6, false)}</span>
                      {isCurrent && (
                        <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-primary/15 px-1.5 py-px text-[10px] font-medium text-primary">
                          <Check className="size-2.5" /> Current
                        </span>
                      )}
                    </span>
                    {!!name && (
                      <span className="block truncate font-mono text-[11px] text-muted-foreground">
                        {shortAddress(d.address, 6, false)}
                      </span>
                    )}
                    {/* voting power says who *can* vote; this says who actually does */}
                    <span className="block text-[11px] text-muted-foreground">
                      Voted{" "}
                      <span className="font-semibold text-foreground tabular-nums">
                        {Math.round(d.participation * 100)}%
                      </span>{" "}
                      of the time in the last {recentProposals} proposals.
                    </span>
                  </span>
                  <span className="shrink-0 text-right leading-tight">
                    <span className="block tabular-nums">{smartShortNumber(d.votingPower, 2)} INV</span>
                    <span className="flex items-center justify-end gap-0.5 text-[11px] text-muted-foreground tabular-nums">
                      <Users className="size-2.5" /> {d.delegators}
                    </span>
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
