"use client";

import { STATS_CATEGORIES, type StatsCategoryKey } from "@/lib/markets";
import { cn } from "@/lib/utils";

/** The collateral-category filter shared by the stats tabs. */
export function StatsCategoryChips({
  value,
  onChange,
}: {
  value: StatsCategoryKey;
  onChange: (key: StatsCategoryKey) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {STATS_CATEGORIES.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.key)}
          className={cn(
            "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
            value === c.key
              ? "border-primary bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
          )}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}
