"use client";

import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatDollar } from "@/lib/format";

/**
 * Estimated monthly yield of the FiRM deposits, as a clickable pill: the gross
 * figure, or with `net` what's left after the DBR burn at the user's reference
 * price. The caller decides what a click opens (the yield breakdown).
 */
export function YieldPill({
  value,
  net = false,
  label = net ? "Net:" : "Yield:",
  onClick,
}: {
  value: number;
  net?: boolean;
  label?: string;
  onClick: () => void;
}) {
  // only the net figure can go negative, once the burn outweighs the yield
  const negative = net && value < 0;
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={onClick}
            className={cn(
              "group flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
              negative
                ? "border-destructive/25 bg-destructive/[0.06] text-destructive hover:border-destructive/40 hover:bg-destructive/10"
                : "border-success/25 bg-success/[0.06] text-success hover:border-success/40 hover:bg-success/10",
            )}
          >
            <span className="font-medium">{label}</span>
            <span className="font-bold tabular-nums">{formatDollar(value, 2)}/mo</span>
            <Info
              className={cn(
                "size-3.5 transition-colors",
                negative
                  ? "text-destructive/40 group-hover:text-destructive/70"
                  : "text-success/40 group-hover:text-success/70",
              )}
            />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs">
          {net ? (
            <p className="text-sm"><span className="font-bold">Estimated</span> monthly earnings from your deposits <span className="font-bold">at current yield and prices</span> minus the monthly DBR burn at the <span className="font-bold">DBR reference price</span> you set.</p>
          ) : (
            <p className="text-sm"><span className="font-bold">Estimated</span> monthly earnings from your deposits <span className="font-bold">at current yield and prices</span>. Does not account for borrowing cost.</p>
          )}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
