import { cn } from "@/lib/utils";

/**
 * Square FiRM emblem (emerald badge + white "F") — for favicons / compact spots.
 */
export function FirmMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="FiRM"
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id="firmBadge" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4ADE9B" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="11" fill="url(#firmBadge)" />
      <rect width="40" height="20" rx="11" fill="#ffffff" fillOpacity="0.12" />
      <g fill="#ffffff">
        <rect x="11.5" y="10" width="6" height="20" rx="2.4" />
        <rect x="11.5" y="10" width="17" height="6" rx="2.4" />
        <rect x="11.5" y="18.5" width="12.5" height="5.5" rx="2.2" />
      </g>
    </svg>
  );
}

/**
 * Sleek animated FiRM banner. The wordmark assembles letter-by-letter on mount
 * (staggered reveal) and a light sweeps across it on hover. Self-contained
 * colors so it reads on light & dark; honors prefers-reduced-motion.
 */
export function FirmLogo({ height = 32, className }: { height?: number; className?: string }) {
  return (
    <span
      aria-label="FiRM"
      role="img"
      className={cn(
        "firm-logo relative inline-flex select-none items-center overflow-hidden rounded-lg bg-gradient-to-br from-[color-mix(in_oklab,var(--color-primary),white_16%)] to-[color-mix(in_oklab,var(--color-primary),black_18%)] px-3 font-extrabold leading-none tracking-tight text-primary-foreground shadow-sm transition-transform duration-300 hover:scale-[1.04]",
        className,
      )}
      style={{ height, fontSize: Math.round(height * 0.55) }}
    >
      <span aria-hidden className="firm-shine" />
      <span aria-hidden className="relative flex">
        {"FiRM".split("").map((c, i) => (
          <span key={i} className="firm-letter" style={{ animationDelay: `${i * 85}ms` }}>
            {c}
          </span>
        ))}
      </span>
    </span>
  );
}
