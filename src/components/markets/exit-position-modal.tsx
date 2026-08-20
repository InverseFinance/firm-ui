"use client";

import { useState } from "react";
import { formatUnits } from "viem";
import { LogOut, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { SlippageInput, ImpactRow } from "@/components/markets/leverage-controls";
import { PositionSummary } from "@/components/markets/position-summary";
import { useLeverageDownImpact } from "@/hooks/use-ale";
import { useDolaPrice } from "@/hooks/use-markets";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { txLeverageDown, defaultAleSlippage, type AleData } from "@/lib/firm-ale";
import { formatNumber, shortenNumber } from "@/lib/format";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";

/**
 * One-click full exit: withdraw all collateral, sell it for DOLA (via the ALE),
 * repay the market debt, and receive any remainder. Equivalent to a max
 * deleverage with no extra wallet repayment.
 */
export function ExitPositionModal({
  market,
  position,
  accountDbr,
  aleData,
  open,
  onOpenChange,
  onDone,
}: {
  market: FirmMarket;
  position: FirmPosition;
  accountDbr: AccountDBR;
  aleData: AleData;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: () => void;
}) {
  const dolaPrice = useDolaPrice();
  const [slippage, setSlippage] = useState(() => defaultAleSlippage(market));

  const deposits = position.deposits;
  const { impact, isLoading } = useLeverageDownImpact(
    market,
    aleData,
    deposits,
    slippage,
    dolaPrice,
    open && deposits > 0,
  );

  const slipFactor = 1 - (parseFloat(slippage) || 0) / 100;
  const dolaOut = impact?.dolaAmount ?? 0;
  const minDolaOut = dolaOut * slipFactor;
  const debtRepaid = Math.min(minDolaOut, position.debt);
  const toWallet = Math.max(0, minDolaOut - position.debt);
  const error = impact?.errorMsg;
  const quoting = isLoading || !impact;

  const { run, isPending } = useFirmAction(() => {
    onDone();
    onOpenChange(false);
  }, { market });

  // exact full deposits → no overshoot when withdrawing everything
  const exitCol = formatUnits(position.depositsRaw, market.decimals ?? 18);

  function exit() {
    run("Sell collateral & exit", () => txLeverageDown(market, aleData, exitCol, minDolaOut, "0", slippage));
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <LogOut className="size-4" />
            </span>
            Sell collateral &amp; exit position
          </DialogTitle>
          <DialogDescription>
            Sell all your {market.name} deposits for DOLA, repay your debt, and receive any remaining DOLA 
            in a single transaction.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <SlippageInput value={slippage} onChange={setSlippage} />

          <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-4">
          <ImpactRow
              label="Quote"
              value={`≈ ${deposits?formatNumber(dolaOut/deposits, 4):'n/a'} DOLA per ${market.underlying.symbol}`}
              loading={quoting}
            />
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
            depositsDelta={-deposits}
            debtDelta={-debtRepaid}
            accountDbr={accountDbr}
          />

          {error && (
            <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
          )}

          <Button
            className="w-full"
            size="lg"
            disabled={quoting || !!error || isPending || minDolaOut <= 0}
            onClick={exit}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Exiting position…
              </>
            ) : quoting ? (
              "Fetching quote…"
            ) : (
              "Sell collateral & exit"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
