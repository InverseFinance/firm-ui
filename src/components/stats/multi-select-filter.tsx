"use client";

// Multi-choice filter with type-ahead for the stats toolbars: picks show as
// chips, typing narrows the suggestions, Enter takes the highlighted one and
// Backspace on an empty field drops the last pick. Option lists can run to
// every address in a table, so only the first few dozen matches are rendered.
import { useEffect, useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

export type FilterOption = {
  /** unique key, and what the filter stores */
  value: string;
  label: string;
  /** more text the query matches, e.g. the full address behind a short label */
  searchText?: string;
  icon?: React.ReactNode;
  /** second line in the suggestion list, e.g. the address under a known name */
  hint?: string;
  mono?: boolean;
};

const MAX_SUGGESTIONS = 50;

export function MultiSelectFilter({
  options,
  selected,
  onChange,
  placeholder,
  noun,
  customOption,
  describe,
  mono,
  className,
}: {
  options: FilterOption[];
  selected: string[];
  onChange: (values: string[]) => void;
  placeholder: string;
  /** plural, for the list header: "markets", "addresses" */
  noun: string;
  /** an option for a query nothing in the list matches (e.g. a pasted address),
   *  also used to label picks that aren't in the current list */
  customOption?: (query: string) => FilterOption | null;
  /** how to show a pick the current list doesn't offer (picked under another tab) */
  describe?: (value: string) => FilterOption | null | undefined;
  /** monospace typing, for hex input */
  mono?: boolean;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const byValue = useMemo(() => new Map(options.map((o) => [o.value, o])), [options]);

  const q = query.trim();
  const matches = useMemo(() => {
    const needle = q.toLowerCase();
    const picked = new Set(selected);
    return options.filter(
      (o) =>
        !picked.has(o.value) &&
        (!needle ||
          o.label.toLowerCase().includes(needle) ||
          !!o.searchText?.toLowerCase().includes(needle)),
    );
  }, [options, selected, q]);
  const custom = !matches.length && q ? customOption?.(q) ?? null : null;
  const suggestions =
    custom && !selected.includes(custom.value) ? [custom] : matches.slice(0, MAX_SUGGESTIONS);

  useEffect(() => {
    setActive(0);
  }, [q, open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  // keep the keyboard-highlighted row visible
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  const optionFor = (value: string): FilterOption =>
    byValue.get(value) ?? describe?.(value) ?? customOption?.(value) ?? { value, label: value };

  const pick = (o: FilterOption) => {
    onChange([...selected, o.value]);
    setQuery("");
    // stay open for the next pick
    inputRef.current?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") return setOpen(false);
    if (e.key === "Tab") return setOpen(false);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) return setOpen(true);
      if (!suggestions.length) return;
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => (i + step + suggestions.length) % suggestions.length);
      return;
    }
    if (e.key === "Enter" && open && suggestions[active]) {
      e.preventDefault();
      pick(suggestions[active]);
      return;
    }
    if (e.key === "Backspace" && !query && selected.length) {
      onChange(selected.slice(0, -1));
    }
  };

  return (
    <div ref={wrapRef} className={cn("relative", className)}>
      <div
        onClick={() => inputRef.current?.focus()}
        className={cn(
          "flex min-h-9 w-full cursor-text flex-wrap items-center gap-1 rounded-2xl border border-input bg-background py-1 pl-2 pr-1 text-xs transition-colors",
          open && "border-primary",
        )}
      >
        {selected.map((value) => {
          const o = optionFor(value);
          return (
            <span
              key={value}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/15 py-0.5 pl-2 pr-0.5 text-[11px] font-medium text-primary"
            >
              {o.icon}
              <span className={cn("truncate", o.mono && "font-mono")}>{o.label}</span>
              <button
                type="button"
                aria-label={`Remove ${o.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onChange(selected.filter((v) => v !== value));
                }}
                className="rounded-full p-0.5 transition-colors hover:bg-primary/20"
              >
                <X className="size-3" />
              </button>
            </span>
          );
        })}
        <input
          ref={inputRef}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          value={query}
          placeholder={selected.length ? "Add…" : placeholder}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className={cn(
            "h-7 min-w-[5rem] flex-1 bg-transparent px-1 text-xs text-foreground outline-none placeholder:text-muted-foreground",
            mono && "font-mono",
          )}
        />
        {selected.length > 0 && (
          <button
            type="button"
            aria-label={`Clear the ${noun}`}
            title="Clear"
            onClick={(e) => {
              e.stopPropagation();
              onChange([]);
            }}
            className="rounded-full p-1 text-muted-foreground transition-colors hover:text-foreground"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {open && (
        <div
          role="listbox"
          aria-multiselectable
          ref={listRef}
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-72 overflow-y-auto rounded-lg border border-border bg-popover shadow-lg"
        >
          <div className="sticky top-0 border-b border-border/60 bg-popover px-3 py-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
            {custom
              ? `Not in this table · filter by it anyway`
              : matches.length > suggestions.length
                ? `${suggestions.length} of ${matches.length} ${noun} · type to narrow`
                : `${matches.length} ${noun}`}
          </div>
          {suggestions.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">
              {q ? `No ${noun} match “${q}”.` : `All ${noun} picked.`}
            </p>
          ) : (
            suggestions.map((o, i) => (
              <button
                key={o.value}
                type="button"
                role="option"
                aria-selected={i === active}
                data-index={i}
                onMouseEnter={() => setActive(i)}
                // keep focus in the field, so the list stays open for the next pick
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-left text-sm transition-colors",
                  i === active ? "bg-accent" : "hover:bg-accent/60",
                )}
              >
                {o.icon}
                <span className="min-w-0 flex-1">
                  <span className={cn("block truncate", o.mono && "font-mono text-xs")}>{o.label}</span>
                  {o.hint && (
                    <span className="block truncate font-mono text-[11px] text-muted-foreground">{o.hint}</span>
                  )}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
