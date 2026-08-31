"use client";

import { Info } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/**
 * The ⓘ that sits beside a column header and explains what the number is.
 * Needs a TooltipProvider somewhere above it.
 */
export function InfoTip({ label, hint }: { label: string; hint: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          // Radix already wires the hint up as this button's description, so the
          // name only has to say which column it belongs to
          aria-label={`About ${label}`}
          className="shrink-0 text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:outline-none"
        >
          <Info className="size-3" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[17rem] normal-case tracking-normal">
        <p className="text-xs leading-relaxed">{hint}</p>
      </TooltipContent>
    </Tooltip>
  );
}
