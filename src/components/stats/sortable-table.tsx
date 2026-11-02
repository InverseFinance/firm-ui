"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { InfoTip } from "@/components/markets/info-tip";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type Column<T> = {
  key: string;
  header: string;
  /** what the column means, as an ⓘ beside the header (needs a TooltipProvider above) */
  hint?: string;
  /** rendered cell content */
  cell: (row: T) => React.ReactNode;
  /** value used for sorting; omit to make the column non-sortable */
  sortValue?: (row: T) => number | string;
  align?: "left" | "right";
  className?: string;
};

/** A body row as its own component, so a cell that throws costs that row and not the table. */
function BodyRow<T>({ row, columns, className }: { row: T; columns: Column<T>[]; className?: string }) {
  return (
    <tr className={cn("border-b border-border/40 transition-colors last:border-0 hover:bg-primary/[0.04]", className)}>
      {columns.map((c) => (
        <td
          key={c.key}
          className={cn(
            "whitespace-nowrap px-4 py-3 tabular-nums",
            c.align === "right" && "text-right",
            c.className,
          )}
        >
          {c.cell(row)}
        </td>
      ))}
    </tr>
  );
}

export function SortableTable<T>({
  columns,
  rows,
  isLoading,
  emptyText = "No data.",
  defaultSort,
  minWidth = 640,
  maxRows,
  pinned,
  rowClassName,
}: {
  columns: Column<T>[];
  rows: T[];
  isLoading?: boolean;
  emptyText?: string;
  defaultSort?: { key: string; dir: "asc" | "desc" };
  minWidth?: number;
  maxRows?: number;
  /** rows held on top whatever the sort, e.g. a reference row */
  pinned?: (row: T) => boolean;
  rowClassName?: (row: T) => string | undefined;
}) {
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(defaultSort ?? null);

  const sorted = useMemo(() => {
    const col = sort && columns.find((c) => c.key === sort.key);
    let out = rows;
    if (sort && col?.sortValue) {
      const dir = sort.dir === "asc" ? 1 : -1;
      out = [...rows].sort((a, b) => {
        const av = col.sortValue!(a);
        const bv = col.sortValue!(b);
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });
    }
    return pinned ? [...out.filter(pinned), ...out.filter((r) => !pinned(r))] : out;
  }, [rows, sort, columns, pinned]);

  const view = maxRows ? sorted.slice(0, maxRows) : sorted;

  const toggle = (key: string) => {
    const col = columns.find((c) => c.key === key);
    if (!col?.sortValue) return;
    setSort((prev) =>
      prev?.key === key ? { key, dir: prev.dir === "asc" ? "desc" : "asc" } : { key, dir: "desc" },
    );
  };

  return (
    <div className="relative overflow-x-auto rounded-2xl border border-border/60 bg-card">
      <table className="w-full text-sm" style={{ minWidth }}>
        <thead>
          <tr className="border-b border-border/60 bg-muted/50">
            {columns.map((c) => {
              const sortable = !!c.sortValue;
              const active = sort?.key === c.key;
              return (
                <th
                  key={c.key}
                  onClick={() => toggle(c.key)}
                  className={cn(
                    "whitespace-nowrap px-4 py-3 text-xs font-medium uppercase tracking-wide text-muted-foreground",
                    c.align === "right" ? "text-right" : "text-left",
                    sortable && "cursor-pointer select-none hover:text-foreground",
                  )}
                >
                  <span className={cn("inline-flex items-center gap-1", c.align === "right" && "flex-row-reverse")}>
                    {c.header}
                    {c.hint && (
                      // the ⓘ explains the column without also sorting it
                      <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
                        <InfoTip label={c.header} hint={c.hint} />
                      </span>
                    )}
                    {sortable &&
                      (active ? (
                        sort!.dir === "asc" ? (
                          <ArrowUp className="size-3 text-primary" />
                        ) : (
                          <ArrowDown className="size-3 text-primary" />
                        )
                      ) : (
                        <ChevronsUpDown className="size-3 opacity-40" />
                      ))}
                  </span>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            Array.from({ length: 8 }).map((_, i) => (
              <tr key={i} className="border-b border-border/40">
                <td colSpan={columns.length} className="px-4 py-3">
                  <Skeleton className="h-5 w-full" />
                </td>
              </tr>
            ))
          ) : view.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-12 text-center text-muted-foreground">
                {emptyText}
              </td>
            </tr>
          ) : (
            view.map((row, i) => (
              <ErrorBoundary
                key={i}
                name="A table row"
                resetKeys={[row]}
                fallback={
                  <tr className="border-b border-border/40 last:border-0">
                    <td colSpan={columns.length} className="px-4 py-3 text-xs text-destructive">
                      <span className="inline-flex items-center gap-1.5">
                        <AlertTriangle className="size-3.5" /> This row couldn&apos;t be displayed.
                      </span>
                    </td>
                  </tr>
                }
              >
                <BodyRow row={row} columns={columns} className={rowClassName?.(row)} />
              </ErrorBoundary>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
