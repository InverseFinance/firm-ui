"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useMerklRewardTokens } from "@/hooks/use-merkl";
import { formatDate, formatPercent } from "@/lib/format";
import { activeMerklBorrowApr, effectiveBorrowApr } from "@/lib/firm-math";
import { cn } from "@/lib/utils";
import type { FirmMarket } from "@/types/firm";

/**
 * How much longer the incentive runs, from `merklCampaignEndTimestamp` (ms).
 *
 * Deliberately prominent: a borrow APR that expires in days is a different
 * proposition from a standing rate, and the net yield it feeds into gives no
 * hint on its own that it's temporary.
 */
export function merklEndsText(endsAt: number | null | undefined): string | null {
  if (!endsAt) return null;
  const days = (endsAt - Date.now()) / 86_400_000;
  if (days <= 0) return "ended";
  if (days < 1) return "ends today";
  if (days < 2) return "ends tomorrow";
  if (days < 14) return `ends in ${Math.round(days)} days`;
  return `ends ${formatDate(endsAt)}`;
}

/**
 * The borrow-side Merkl incentive on a market, as a pill.
 *
 * Styled to sit on a row's top edge beside the wallet-balance pill, so the
 * caller supplies the positioning. An opaque background because it straddles
 * that edge — a translucent one would show the border running through it — and
 * `text-success` on card rather than a solid success fill, which swings between
 * dark and near-neon across the app's themes.
 */
export function MerklBadge({
  market,
  className,
  /** DBR price in USD, so the tooltip can show the effective rate it produces */
  dbrPriceUsd,
}: {
  market: FirmMarket;
  className?: string;
  dbrPriceUsd?: number;
}) {
  const rewardTokens = useMerklRewardTokens(market);
  const apr = activeMerklBorrowApr(market);
  if (apr <= 0) return null;

  const endsText = merklEndsText(market.merklCampaignEndTimestamp);
  const rewardNames = rewardTokens
    .map((t) => t.symbol)
    .filter(Boolean)
    .join(" and ");
  const grossApr = (dbrPriceUsd ?? 0) * 100;
  const netApr = effectiveBorrowApr(dbrPriceUsd ?? 0, apr);

  return (
    // self-contained provider: this lands in table rows that have none of their
    // own, and nesting providers is harmless
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            className={cn(
              "inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-card px-2 py-0.5 text-[11px] text-success shadow-sm ring-1 ring-success/30",
              className,
            )}
          >
            <span className="font-semibold tabular-nums">+{formatPercent(apr)}</span>
            {rewardTokens
              .filter((t) => t.icon)
              // a campaign can pay in more than one token; more than three logos
              // would crowd the pill and the tooltip names them anyway
              .slice(0, 3)
              .map((t) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={t.icon}
                  src={t.icon}
                  alt={t.symbol ?? ""}
                  width={12}
                  height={12}
                  className="size-3 rounded-full"
                />
              ))}
            <span className="text-success/80">borrow reward</span>
            {endsText && (
              // hidden on phones: the pill shares the row's top edge with the
              // wallet-balance pill, and the extra words push the two together
              <span className="hidden text-success/60 sm:inline">· {endsText}</span>
            )}
          </span>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-[19rem]">
          <p className="text-xs leading-relaxed">
            Merkl is paying {rewardNames ? `${rewardNames} ` : ""}rewards on DOLA borrowed against
            this collateral, worth {formatPercent(apr)} a year. They are earned on your debt, so
            they cut your borrowing cost
            {grossApr > 0 ? (
              <>
                {" "}
                from {formatPercent(grossApr)} to{" "}
                <span className="font-semibold">{formatPercent(netApr)}</span>
              </>
            ) : null}
            , and a more levered position captures more of them.
            {endsText ? (
              <>
                {" "}
                This campaign <span className="font-semibold">{endsText}</span>.
              </>
            ) : null}{" "}
            The rate floats as total borrowing changes, and rewards are claimed from Merkl rather
            than accruing to your position.
          </p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
