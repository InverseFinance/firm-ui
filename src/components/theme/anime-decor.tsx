"use client";

import { useSkin } from "@/components/theme/skin-provider";
import { FirmMascot } from "@/components/brand/firm-mascot";

/** Decorative mascot shown only on the "anime" skin — a floating corner avatar. */
export function AnimeDecor() {
  const { skin } = useSkin();
  if (skin !== "anime") return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed bottom-3 left-3 z-20 hidden select-none sm:block"
    >
      <div className="anime-float drop-shadow-[0_10px_30px_rgba(244,114,182,0.4)]">
        <FirmMascot size={128} />
      </div>
    </div>
  );
}
