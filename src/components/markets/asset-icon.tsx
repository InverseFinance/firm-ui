"use client";

import { useState } from "react";
import type { FirmMarket } from "@/types/firm";
import { getLpPairImages } from "@/lib/markets";
import { cn } from "@/lib/utils";

function resolveSrc(market: FirmMarket): string | undefined {
  const u = market.underlying;
  const raw = u?.image || u?.protocolImage || market.icon;
  if (!raw) return undefined;
  if (raw.startsWith("/")) return `https://www.inverse.finance${raw}`;
  return raw;
}

// Two pair logos side by side with a 40% overlap; the composition spans `size`.
const LP_OVERLAP = 0.4;

function LpIcon({
  images,
  name,
  size,
  className,
  onError,
}: {
  images: [string, string];
  name: string;
  size: number;
  className?: string;
  onError: () => void;
}) {
  const subSize = size / (2 - LP_OVERLAP);
  return (
    <div
      className={cn("flex shrink-0 items-center", className)}
      style={{ width: size, height: size }}
    >
      {images.map((src, i) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          key={i}
          src={src}
          alt={i === 0 ? name : ""}
          width={subSize}
          height={subSize}
          onError={onError}
          className="rounded-full bg-secondary object-contain ring-1 ring-background"
          style={{
            width: subSize,
            height: subSize,
            marginLeft: i > 0 ? -subSize * LP_OVERLAP : 0,
          }}
        />
      ))}
    </div>
  );
}

/** A token that isn't a market's collateral (ex: a vault's underlying), its initials if the logo fails. */
export function TokenLogo({
  src,
  symbol,
  size = 32,
  className,
}: {
  src?: string;
  symbol: string;
  size?: number;
  className?: string;
}) {
  const [errored, setErrored] = useState(false);
  if (!src || errored) {
    return (
      <div
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground",
          className,
        )}
        style={{ width: size, height: size }}
      >
        {symbol.slice(0, 3).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={symbol}
      width={size}
      height={size}
      onError={() => setErrored(true)}
      className={cn("shrink-0 rounded-full bg-secondary object-contain", className)}
      style={{ width: size, height: size }}
    />
  );
}

export function AssetIcon({ market, size = 32, className }: { market: FirmMarket; size?: number; className?: string }) {
  const [errored, setErrored] = useState(false);
  const src = resolveSrc(market);
  const lpImages = getLpPairImages(market);
  const initials = market.name.replace(/^(yv-|st-)/, "").slice(0, 3).toUpperCase();

  if (lpImages && !errored) {
    return (
      <LpIcon
        images={lpImages}
        name={market.name}
        size={size}
        className={className}
        onError={() => setErrored(true)}
      />
    );
  }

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
