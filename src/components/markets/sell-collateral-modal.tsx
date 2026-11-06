"use client";

import { useState } from "react";
import { formatUnits } from "viem";
import { Eraser, LogOut, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  SlippageInput,
  ImpactRow,
  PriceImpactRow,
  PriceImpactWarning,
} from "@/components/markets/leverage-controls";
import { PositionSummary } from "@/components/markets/position-summary";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { useCoverDebtSale, useLeverageDownImpact } from "@/hooks/use-ale";
import { useDolaMarketPrice } from "@/hooks/use-markets";
import { useFirmAction } from "@/hooks/use-firm-actions";
import {
  coverDebtMarginText,
  txLeverageDown,
  defaultAleSlippage,
  swapPriceImpact,
  type AleData,
} from "@/lib/firm-ale";
import { formatNumber } from "@/lib/format";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";

/** "exit" sells all the collateral; "clearDebt" sells just enough to repay the debt. */
export type SellCollateralMode = "exit" | "clearDebt";

const COPY = {
  exit: {
    icon: LogOut,
    title: "Sell collateral & exit position",
    action: "Sell collateral & exit",
    pending: "Exiting position…",
  },
  clearDebt: {
    icon: Eraser,
    title: "Sell collateral & clear debt",
    action: "Sell collateral & clear debt",
    pending: "Clearing debt…",
  },
} as const;

/**
 * One-click deleverage through the ALE: withdraw collateral, sell it for DOLA,
 * repay the market debt, and receive any DOLA left over, in a single transaction.
 * Exiting sells every last unit; clearing the debt sells just enough to repay it
 * (sized by `getCollateralToCoverDebt`) and leaves the rest deposited.
 */
export function SellCollateralModal({
  mode,
  market,
  position,
  accountDbr,
  aleData,
  open,
  onOpenChange,
  onDone,
}: {
  mode: SellCollateralMode;
  market: FirmMarket;
  position: FirmPosition;
  accountDbr: AccountDBR;
  aleData: AleData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  // sizing falls back to $1 while DOLA's market price loads, the price impact waits for it
  const { price: dolaMarketPrice, isLoading: dolaPriceLoading } = useDolaMarketPrice();
  const dolaPrice = dolaMarketPrice ?? 1;
  const [slippage, setSlippage] = useState(() => defaultAleSlippage(market));
  const isExit = mode === "exit";
  const copy = COPY[mode];

  // exiting quotes the whole balance; clearing the debt sizes the sale first, and
  // the quote that confirmed that size is the one shown and sent
  const exitQuote = useLeverageDownImpact(
    market,
    aleData,
    position.deposits,
    slippage,
    dolaPrice,
    open && isExit && position.deposits > 0,
  );
  const cover = useCoverDebtSale(
    market,
    aleData,
    position.debt,
    position.depositsRaw,
    slippage,
    dolaPrice,
    open && !isExit,
  );

  const collateral = isExit ? position.deposits : (cover.sale?.collateral ?? 0);
  const dolaOut = isExit ? (exitQuote.impact?.dolaAmount ?? 0) : (cover.sale?.dolaOut ?? 0);
  const error = isExit ? exitQuote.impact?.errorMsg : cover.sale?.errorMsg;
  const quoting = isExit ? exitQuote.isLoading || !exitQuote.impact : cover.isLoading || !cover.sale;
  const oracleEstimate = isExit ? exitQuote.impact?.oracleEstimate : cover.sale?.oracleEstimate;
  const priceImpact =
    !quoting && !error && !oracleEstimate && dolaMarketPrice !== undefined
      ? swapPriceImpact("down", dolaOut, collateral, market.price, dolaMarketPrice)
      : undefined;

  const slipFactor = 1 - (parseFloat(slippage) || 0) / 100;
  const minDolaOut = dolaOut * slipFactor;
  const debtRepaid = Math.min(minDolaOut, position.debt);
  const toWallet = Math.max(0, minDolaOut - position.debt);
  // even selling everything wouldn't repay it all at this quote
  const shortfall = !isExit && !!cover.sale && !error && !cover.sale.covers;

  const { run, isPending } = useFirmAction(() => {
    onDone();
    onOpenChange(false);
  }, { market });

  function submit() {
    // exiting sends the exact full balance, so withdrawing everything can't overshoot
    const amount = isExit ? formatUnits(position.depositsRaw, market.decimals ?? 18) : cover.sale!.amount;
    run(copy.action, () => txLeverageDown(market, aleData, amount, minDolaOut, "0", slippage));
  }

  const Icon = copy.icon;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Icon className="size-4" />
            </span>
            {copy.title}
          </DialogTitle>
          <DialogDescription>
            {isExit
              ? `Sell all your ${market.name} deposits for DOLA, repay your debt, and receive any remaining DOLA in a single transaction.`
              : `Sell just enough ${market.name} for DOLA to repay all your debt, with a ${coverDebtMarginText(market)} margin, and keep the rest of your collateral deposited. Any DOLA left over is sent to your wallet.`}
          </DialogDescription>
        </DialogHeader>

        {/* a crash in the quote details stays inside the dialog, which can still be closed */}
        <ErrorBoundary name={copy.title}>
          <div className="space-y-4">
            <SlippageInput value={slippage} onChange={setSlippage} />

            <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-4">
              {!isExit && (
                <ImpactRow
                  label="Collateral sold"
                  value={`≈ ${formatNumber(collateral, 4)} ${market.name}`}
                  loading={quoting}
                />
              )}
              <ImpactRow
                label="Quote"
                value={`≈ ${collateral ? formatNumber(dolaOut / collateral, 4) : "n/a"} DOLA per ${market.underlying.symbol}`}
                loading={quoting}
              />
              <PriceImpactRow label="Price impact" impact={priceImpact} loading={quoting || dolaPriceLoading} />
              <ImpactRow
                label="DOLA from collateral sale"
                value={`≈ ${formatNumber(dolaOut, 2)} (min ${formatNumber(minDolaOut, 2)})`}
                loading={quoting}
              />
              <ImpactRow label="Debt repaid" value={`≈ ${formatNumber(debtRepaid, 2)}`} loading={quoting} />
              <ImpactRow
                label="DOLA sent to your wallet"
                value={`≈ ${formatNumber(toWallet, 2)}`}
                loading={quoting}
              />
            </div>

            <PositionSummary
              market={market}
              position={position}
              depositsDelta={-collateral}
              debtDelta={-debtRepaid}
              accountDbr={accountDbr}
            />

            {error && (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
            )}
            <PriceImpactWarning impact={priceImpact} />
            {shortfall && (
              <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
                Selling all your {market.name} wouldn&apos;t repay your whole debt at the current quote.
                Repay part of it from your wallet first, then clear the rest.
              </p>
            )}

            <Button
              className="w-full"
              size="lg"
              disabled={quoting || !!error || isPending || minDolaOut <= 0 || shortfall}
              onClick={submit}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> {copy.pending}
                </>
              ) : quoting ? (
                "Fetching quote…"
              ) : (
                copy.action
              )}
            </Button>
          </div>
        </ErrorBoundary>
      </DialogContent>
    </Dialog>
  );
}
