"use client";

import { useState } from "react";
import type { FirmMarket } from "@/types/firm";
import { cn } from "@/lib/utils";

function resolveSrc(market: FirmMarket): string | undefined {
  const u = market.underlying;
  const raw = u?.image || u?.protocolImage || market.icon;
  if (!raw) return undefined;
  if (raw.startsWith("/")) return `https://www.inverse.finance${raw}`;
  return raw;
}

export function AssetIcon({ market, size = 32, className }: { market: FirmMarket; size?: number; className?: string }) {
  const [errored, setErrored] = useState(false);
  const src = resolveSrc(market);
  const initials = market.name.replace(/^(yv-|st-)/, "").slice(0, 3).toUpperCase();

  if (!src || errored) {
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground",
          className,
        )}
        style={{ width: size, height: size }}
      >
        {initials}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={market.name}
      width={size}
      height={size}
      onError={() => setErrored(true)}
      className={cn("shrink-0 rounded-full bg-secondary object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}
