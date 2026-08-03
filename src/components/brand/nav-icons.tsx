"use client";

import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Custom line-art nav icons with tasteful on-hover animations.
 * Each icon animates via the parent link's `group` hover state, so the
 * containing <Link>/<a> must carry the `group` class. Animations respect
 * `prefers-reduced-motion`.
 */

export type NavIconProps = { className?: string };

const SVG = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

const base = "shrink-0 overflow-visible";
// transform-box/origin so SVG transforms pivot around each shape, not the page
const fillBox = { transformBox: "fill-box" as const, transformOrigin: "center" };

/** Markets — a grid of tiles that scrolls vertically on hover. */
export function MarketsIcon({ className }: NavIconProps) {
  const clipId = useId();
  return (
    <svg {...SVG} className={cn("shrink-0", className)}>
      <clipPath id={clipId}>
        <rect x="2" y="2" width="20" height="20" rx="3" />
      </clipPath>
      {/* static window; the inner group scrolls within it */}
      <g clipPath={`url(#${clipId})`}>
        <g className="transition-transform duration-500 ease-in-out group-hover:[transform:translateY(-11px)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]">
          {/* three rows of tiles; the window shows two at a time and scrolls up one row */}
          <rect x="3" y="3" width="7" height="7" rx="1.7" />
          <rect x="14" y="3" width="7" height="7" rx="1.7" />
          <rect x="3" y="14" width="7" height="7" rx="1.7" />
          <rect x="14" y="14" width="7" height="7" rx="1.7" />
          <rect x="3" y="25" width="7" height="7" rx="1.7" />
          <rect x="14" y="25" width="7" height="7" rx="1.7" />
        </g>
      </g>
    </svg>
  );
}

/** Dashboard — a donut chart whose slice detaches and rotates out on hover. */
export function DashboardIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* the ring, opened up where the slice sits */}
      <path d="M20.4 10.3a8.7 8.7 0 1 1-6.7-6.7" />
      {/* the slice: pivots around the donut centre and eases outward on hover */}
      <g
        className="transition-transform duration-500 ease-out group-hover:[transform:rotate(14deg)_translate(1.6px,-1.2px)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]"
        style={{ transformBox: "view-box", transformOrigin: "12px 12px" }}
      >
        <path d="M15.2 3.5A8.7 8.7 0 0 1 20.5 8.8L12 12Z" />
      </g>
      {/* hub */}
      <circle cx="12" cy="12" r="2.1" />
    </svg>
  );
}

/** Borrowing Credits — a coin that flips on its axis. */
export function CreditsIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className, "[perspective:200px]")}>
      <g
        className="transition-transform duration-700 ease-out group-hover:[transform:rotateY(360deg)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]"
        style={{ ...fillBox, transformStyle: "preserve-3d" }}
      >
        <circle cx="12" cy="12" r="8.5" />
        <path d="M12 7v10" />
        <path d="M14.5 9.3c0-1-1.1-1.7-2.5-1.7s-2.5.7-2.5 1.8c0 2.3 5 1.2 5 3.5 0 1.1-1.1 1.8-2.5 1.8s-2.5-.7-2.5-1.7" />
      </g>
    </svg>
  );
}

/** Stats — bars that grow with a staggered rise. */
export function StatsIcon({ className }: NavIconProps) {
  const bar = "transition-transform duration-300 ease-out motion-reduce:transition-none motion-reduce:group-hover:scale-y-100";
  const origin = { transformBox: "fill-box" as const, transformOrigin: "bottom" };
  return (
    <svg {...SVG} className={cn(base, className)}>
      <line x1="4" y1="20.5" x2="20" y2="20.5" />
      <line x1="7" y1="20.5" x2="7" y2="14" className={cn(bar, "group-hover:scale-y-150")} style={{ ...origin, transitionDelay: "0ms" }} />
      <line x1="12" y1="20.5" x2="12" y2="10" className={cn(bar, "group-hover:scale-y-125")} style={{ ...origin, transitionDelay: "80ms" }} />
      <line x1="17" y1="20.5" x2="17" y2="6" className={cn(bar, "group-hover:scale-y-110")} style={{ ...origin, transitionDelay: "160ms" }} />
    </svg>
  );
}

/** Community — two people side by side; a third joins from the right on hover. */
export function CommunityIcon({ className }: NavIconProps) {
  // overlapping figures fill with the page background so they occlude their neighbour cleanly
  const mask = "var(--color-background)";
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* first person */}
      <g>
        <circle cx="7.5" cy="8" r="2.3" />
        <path d="M4.2 17.5a3.3 3.3 0 0 1 6.6 0" />
      </g>
      {/* second person (masks the slight overlap with the first) */}
      <g>
        <circle cx="12.5" cy="8" r="2.3" fill={mask} />
        <path d="M9.2 17.5a3.3 3.3 0 0 1 6.6 0" fill={mask} />
      </g>
      {/* newcomer — fades, slides and pops into the group from the right on hover */}
      <g
        className="opacity-0 [transform:translateX(3.5px)_scale(0.8)] transition-all duration-500 ease-out group-hover:opacity-100 group-hover:[transform:translateX(0)_scale(1)] motion-reduce:transition-none motion-reduce:group-hover:opacity-100 motion-reduce:group-hover:[transform:none]"
        style={{ transformBox: "fill-box", transformOrigin: "center bottom" }}
      >
        <circle cx="17.5" cy="8" r="2.3" fill={mask} />
        <path d="M14.2 17.5a3.3 3.3 0 0 1 6.6 0" fill={mask} />
      </g>
    </svg>
  );
}

/** FAQ — a question mark that bobs up. */
export function FaqIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className)}>
      <circle cx="12" cy="12" r="9" />
      <g
        className="transition-transform duration-300 ease-out group-hover:-translate-y-[1.5px] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
        style={fillBox}
      >
        <path d="M9.3 9.4a2.8 2.8 0 0 1 5.4.9c0 1.9-2.7 2.3-2.7 4.1" />
        <circle cx="12" cy="17" r="0.65" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/** Security — a shield whose checkmark draws itself in on hover. */
export function SecurityIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className)}>
      <path
        className="transition-transform duration-300 ease-out group-hover:scale-[1.06] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
        style={fillBox}
        d="M12 3 5 6v5.4c0 4.2 2.9 7.5 7 8.6 4.1-1.1 7-4.4 7-8.6V6l-7-3Z"
      />
      <path
        d="m8.7 12 2.2 2.2 4.2-4.4"
        className="[stroke-dasharray:11] [stroke-dashoffset:11] transition-[stroke-dashoffset] duration-500 ease-out group-hover:[stroke-dashoffset:0] motion-reduce:transition-none"
      />
    </svg>
  );
}

/** Docs — an open book; on hover a page turns over the spine, right to left. */
export function DocsIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className, "[perspective:300px]")}>
      {/* spine */}
      <path d="M12 6.4v12.8" />
      {/* left page (static) */}
      <path d="M12 6.4C10.4 5.2 7.8 4.7 4.5 5.1v12.6C7.8 17.3 10.4 17.8 12 19" />
      {/* right page (static destination stack) */}
      <path d="M12 6.4c1.6-1.2 4.2-1.7 7.5-1.3v12.6c-3.3-.4-5.9.1-7.5 1.3" />
      {/* turning page sweeps around the spine on hover */}
      <path
        className="transition-transform duration-700 ease-in-out group-hover:[transform:rotateY(-168deg)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]"
        style={{ transformBox: "fill-box", transformOrigin: "left center", transformStyle: "preserve-3d" }}
        d="M12 6.4c1.6-1.2 4.2-1.7 7.5-1.3v12.6c-3.3-.4-5.9.1-7.5 1.3"
      />
    </svg>
  );
}
