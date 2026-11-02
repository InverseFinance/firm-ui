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

/** Earn — sparkles; the big one twinkles and the two small ones pop in on hover. */
export function EarnIcon({ className }: NavIconProps) {
  const twinkle =
    "transition-all duration-500 ease-out motion-reduce:transition-none motion-reduce:group-hover:[transform:none] motion-reduce:group-hover:opacity-100";
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* main sparkle */}
      <path
        d="M10 3.2c.55 3.2 1.6 4.25 4.8 4.8-3.2.55-4.25 1.6-4.8 4.8-.55-3.2-1.6-4.25-4.8-4.8 3.2-.55 4.25-1.6 4.8-4.8Z"
        className={cn(twinkle, "group-hover:[transform:rotate(18deg)_scale(1.1)]")}
        style={fillBox}
      />
      {/* small sparkles, staggered */}
      <path
        d="M17.4 12.4c.33 1.9.95 2.52 2.85 2.85-1.9.33-2.52.95-2.85 2.85-.33-1.9-.95-2.52-2.85-2.85 1.9-.33 2.52-.95 2.85-2.85Z"
        className={cn(twinkle, "opacity-55 group-hover:opacity-100 group-hover:[transform:scale(1.18)]")}
        style={{ ...fillBox, transitionDelay: "70ms" }}
      />
      <path
        d="M6.6 16.1c.22 1.28.64 1.7 1.92 1.92-1.28.22-1.7.64-1.92 1.92-.22-1.28-.64-1.7-1.92-1.92 1.28-.22 1.7-.64 1.92-1.92Z"
        className={cn(twinkle, "opacity-40 group-hover:opacity-100 group-hover:[transform:scale(1.22)]")}
        style={{ ...fillBox, transitionDelay: "140ms" }}
      />
    </svg>
  );
}

/** Inverse DAO — a ballot slip that drops into the box on hover. */
export function DaoIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* ballot box */}
      <path d="M3.6 12.6h16.8v7.8H3.6z" />
      <path d="M8.6 12.6v1.9h6.8v-1.9" />
      {/* slip drops into the slot on hover */}
      <g
        className="transition-transform duration-500 ease-out group-hover:[transform:translateY(4.6px)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]"
        style={fillBox}
      >
        <path d="M7.9 3.6h8.2v6.4H7.9z" />
        <path d="m9.9 6.9 1.5 1.5 3-3.1" />
      </g>
    </svg>
  );
}

/** Rate Comparator — a balance whose beam tips on hover, its pans riding along. */
export function ComparatorIcon({ className }: NavIconProps) {
  const ride = "transition-transform duration-500 ease-out motion-reduce:transition-none motion-reduce:group-hover:[transform:none]";
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* post and foot */}
      <path d="M12 4.2v15.8" />
      <path d="M8 20h8" />
      {/* beam pivots on the post */}
      <g
        className={cn(ride, "group-hover:[transform:rotate(-10deg)]")}
        style={{ transformBox: "view-box", transformOrigin: "12px 6.5px" }}
      >
        <path d="M5 6.5h14" />
      </g>
      {/* pans hang from the beam's ends, so they drop and rise with it */}
      <g className={cn(ride, "group-hover:[transform:translateY(1.2px)]")} style={fillBox}>
        <path d="m2.6 13.5 2.4-7 2.4 7" />
        <path d="M2 13.5h6a3 2 0 0 1-6 0Z" />
      </g>
      <g className={cn(ride, "group-hover:[transform:translateY(-1.2px)]")} style={fillBox}>
        <path d="m16.6 13.5 2.4-7 2.4 7" />
        <path d="M16 13.5h6a3 2 0 0 1-6 0Z" />
      </g>
    </svg>
  );
}

/** More — an ellipsis whose dots ripple outward on hover. */
export function MoreIcon({ className }: NavIconProps) {
  const dot = "transition-transform duration-300 ease-out motion-reduce:transition-none motion-reduce:group-hover:[transform:none]";
  return (
    <svg {...SVG} className={cn(base, className)}>
      <circle cx="5.5" cy="12" r="1.6" fill="currentColor" stroke="none"
        className={cn(dot, "group-hover:[transform:translateX(-1.3px)]")} style={fillBox} />
      <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none"
        className={cn(dot, "group-hover:[transform:scale(1.3)]")} style={fillBox} />
      <circle cx="18.5" cy="12" r="1.6" fill="currentColor" stroke="none"
        className={cn(dot, "group-hover:[transform:translateX(1.3px)]")} style={fillBox} />
    </svg>
  );
}

/** Borrow — an open hand; the coin above it drops into the palm on hover. */
export function BorrowIcon({ className }: NavIconProps) {
  return (
    <svg {...SVG} className={cn(base, className)}>
      {/* coin, falls into the hand */}
      <g
        className="transition-transform duration-400 ease-in group-hover:[transform:translateY(4.4px)] motion-reduce:transition-none motion-reduce:group-hover:[transform:none]"
        style={fillBox}
      >
        <circle cx="12" cy="6.2" r="3.1" />
      </g>
      {/* palm + fingers */}
      <path d="M3.8 14.2a1.6 1.6 0 0 1 2.3 0l2 2h3.3a1.5 1.5 0 0 1 0 3H9.5" />
      <path d="M8.1 16.2h5.3l5-1.9a1.6 1.6 0 0 1 1.5 2.8l-6 3.4a3 3 0 0 1-1.5.4H6.6" />
    </svg>
  );
}
