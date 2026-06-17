import { cn } from "@/lib/utils";

/**
 * Stylized SVG mascot for the "Anime" skin — an adult anime girl with
 * shoulder-length green hair, green eyes and an "x" scar on her cheek.
 * Vector placeholder; real key-art can be dropped in later.
 */
export function FirmMascot({ size = 132, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="FiRM mascot"
      className={cn("shrink-0", className)}
    >
      <defs>
        <linearGradient id="mascotHair" x1="40" y1="20" x2="160" y2="180" gradientUnits="userSpaceOnUse">
          <stop stopColor="#4ade9b" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
      </defs>

      {/* back hair / shoulders */}
      <path
        d="M48 70 C48 28 152 28 152 70 L156 160 C156 178 132 178 122 162 C112 154 88 154 78 162 C68 178 44 178 44 160 Z"
        fill="url(#mascotHair)"
      />
      {/* neck */}
      <rect x="88" y="128" width="24" height="26" rx="11" fill="#f4c9a8" />
      {/* face */}
      <ellipse cx="100" cy="98" rx="43" ry="46" fill="#ffe0c6" />
      {/* ears */}
      <circle cx="59" cy="102" r="8" fill="#ffe0c6" />
      <circle cx="141" cy="102" r="8" fill="#ffe0c6" />

      {/* bangs */}
      <path
        d="M57 74 C56 42 144 42 143 74 C138 86 128 72 121 82 C115 71 108 84 100 73 C92 84 85 71 79 82 C72 72 62 86 57 74 Z"
        fill="url(#mascotHair)"
      />
      {/* side locks */}
      <path d="M57 74 C50 96 52 124 58 140 L70 138 C64 118 64 96 70 80 Z" fill="url(#mascotHair)" />
      <path d="M143 74 C150 96 148 124 142 140 L130 138 C136 118 136 96 130 80 Z" fill="url(#mascotHair)" />

      {/* eyes */}
      <g>
        <ellipse cx="82" cy="104" rx="11" ry="13" fill="#ffffff" />
        <ellipse cx="118" cy="104" rx="11" ry="13" fill="#ffffff" />
        <circle cx="83" cy="105" r="8" fill="#10b981" />
        <circle cx="117" cy="105" r="8" fill="#10b981" />
        <circle cx="83" cy="105" r="3.4" fill="#06281d" />
        <circle cx="117" cy="105" r="3.4" fill="#06281d" />
        <circle cx="86" cy="101" r="2.2" fill="#ffffff" />
        <circle cx="120" cy="101" r="2.2" fill="#ffffff" />
      </g>
      {/* eyebrows */}
      <path d="M72 88 q10 -5 20 -1" stroke="#0c8f63" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M108 87 q10 -4 20 1" stroke="#0c8f63" strokeWidth="2.4" strokeLinecap="round" />

      {/* nose + mouth */}
      <path d="M99 112 q2 3 -1 5" stroke="#e3a982" strokeWidth="2" strokeLinecap="round" fill="none" />
      <path d="M92 122 q8 7 16 0" stroke="#c2725a" strokeWidth="2.6" strokeLinecap="round" fill="none" />

      {/* blush */}
      <ellipse cx="74" cy="116" rx="6" ry="3.4" fill="#ff9bb3" opacity="0.6" />
      <ellipse cx="126" cy="116" rx="6" ry="3.4" fill="#ff9bb3" opacity="0.6" />

      {/* "x" scar on the cheek */}
      <g stroke="#b3433f" strokeWidth="2.4" strokeLinecap="round">
        <line x1="120" y1="124" x2="130" y2="134" />
        <line x1="130" y1="124" x2="120" y2="134" />
      </g>
    </svg>
  );
}
