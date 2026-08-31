"use client";

import type { FirmMarket } from "@/types/firm";

/**
 * Protocol points multiplier for a market. Points accrue on the whole deposited
 * position, so leverage multiplies them: pass the leverage level to show what
 * the position actually earns rather than the unlevered base rate.
 */
export function PointsBadge({
  market,
  leverage,
  /**
   * Decimals on the leverage level. Two where it sits beside a position's own
   * est. leverage, so the same number doesn't appear twice in two precisions;
   * one where it qualifies a market's theoretical maximum.
   */
  leverageDecimals = 1,
}: {
  market: FirmMarket;
  leverage?: number;
  leverageDecimals?: number;
}) {
  if (!market.points || market.points <= 0) return null;
  const lev = leverage && leverage > 1 ? leverage : 1;
  const mult = Math.round(market.points * lev);
  const levText = lev.toFixed(leverageDecimals);
  return (
    <span
      className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"
      title={`${market.points}x points base${lev > 1 ? `, ${mult}x at ${levText}x leverage` : ""}`}
    >
      {market.pointsImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={market.pointsImage} alt="" width={14} height={14} className="size-3.5 rounded-full" />
      )}
      {mult}x points{lev > 1 ? ` @ ${levText}x` : ""}
    </span>
  );
}
