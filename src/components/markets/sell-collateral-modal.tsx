"use client";

import { useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits, parseUnits } from "viem";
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
  SAFE_ROUNDS_SLIPPAGE_HINT,
  ImpactRow,
  PriceImpactRow,
  PriceImpactWarning,
  SwapRiskConfirmation,
  swapRisks,
  useSwapRiskConfirmation,
} from "@/components/markets/leverage-controls";
import { PositionSummary } from "@/components/markets/position-summary";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { SafeRoundsNote } from "@/components/markets/safe-rounds-note";
import { useCoverDebtSale, useLeverageDownImpact, useSafeLeverageDownPlan } from "@/hooks/use-ale";
import { useDolaMarketPrice } from "@/hooks/use-markets";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useMultisig } from "@/hooks/use-multisig";
import {
  coverDebtMarginText,
  txLeverageDown,
  defaultAleSlippage,
  swapPriceImpact,
  type AleData,
} from "@/lib/firm-ale";
import { swapReferencePrice } from "@/lib/firm-math";
import { supportsSwapRounds, txSafeLeverageDown } from "@/lib/firm-safe-leverage";
import { formatNumber } from "@/lib/format";
import { askWhyBorrowerLeft } from "@/lib/feedback-client";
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
 * (sized by `getCollateralToCoverDebt`) and leaves the rest deposited. A Safe does
 * the same in batched withdraw-and-repay rounds (lib/firm-safe-leverage), only
 * offered where those work.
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
      ? swapPriceImpact("down", dolaOut, collateral, swapReferencePrice(market), dolaMarketPrice)
      : undefined;

  const slipFactor = 1 - (parseFloat(slippage) || 0) / 100;
  const minDolaOut = dolaOut * slipFactor;
  const debtRepaid = Math.min(minDolaOut, position.debt);
  const toWallet = Math.max(0, minDolaOut - position.debt);
  // even selling everything wouldn't repay it all at this quote
  const shortfall = !isExit && !!cover.sale && !error && !cover.sale.covers;

  const { address } = useAccount();
  const { run, isPending, waitingForSafe } = useFirmAction(() => {
    onDone();
    onOpenChange(false);
  }, { market });

  // exiting sends the exact full balance, so withdrawing everything can't overshoot
  const decimals = market.decimals ?? 18;
  const amount = isExit ? formatUnits(position.depositsRaw, decimals) : cover.sale?.amount;

  // a Safe's rounds, once the sale is sized
  const { isSafe } = useMultisig(market.borrowController);
  // clearing the debt: the Safe's rounds sell more if their swaps give less than quoted
  const safeParams = useMemo(
    () =>
      isSafe && open && amount && !quoting
        ? { market, aleData, sell: parseUnits(amount, decimals), extraDola: 0n, slippagePerc: slippage, repayAll: !isExit }
        : null,
    [isSafe, open, amount, quoting, market, aleData, decimals, slippage, isExit],
  );
  const safe = useSafeLeverageDownPlan(safeParams);
  const waitingForSafePlan = !!safeParams && !safe.error && (safe.isLoading || !safe.plan);
  // a Safe's swaps go through routes still valid when its owners execute them: what
  // they sell, give and repay, and their impact, are its plan's, not the engine's quote's
  const safeSwap = safeParams && !safe.isLoading ? safe.plan?.swap : undefined;
  const shown =
    safeSwap && safe.plan
      ? {
          collateral: safeSwap.collateral,
          dolaOut: safeSwap.dola,
          minDolaOut: Number(formatUnits(safe.plan.minOut, 18)),
          debtRepaid: Number(formatUnits(safe.plan.repaid, 18)),
          toWallet: safeSwap.idle,
          impact:
            dolaMarketPrice !== undefined
              ? swapPriceImpact("down", safeSwap.dola, safeSwap.collateral, swapReferencePrice(market), dolaMarketPrice)
              : undefined,
        }
      : { collateral, dolaOut, minDolaOut, debtRepaid, toWallet, impact: priceImpact };
  // the Safe's rounds, sized up once already, still repaying short of the whole debt
  const safeLeavesDebt = !isExit && !!safeSwap && !!safe.plan && safe.plan.repaid < position.debtRaw;
  // a high price impact, one that can't be measured, or a high slippage on a stable
  // market: sold only once confirmed (asked again each time the dialog opens)
  const swapRisk = swapRisks({
    market,
    impact: shown.impact,
    quoted: open && !quoting && !error && shown.collateral > 0,
    slippage,
  });
  const swapConfirmation = useSwapRiskConfirmation(swapRisk);

  async function submit() {
    if (!amount) return;
    // once it's confirmed, the borrower is asked why they left: all of it sold (its debt repaid with
    // it), or all its debt repaid, the rest of the collateral left in
    const exitType = isExit ? "closed" : position.debtRaw > 0n ? "repaid" : undefined;
    const account = address;
    const hash = await run(copy.action, () =>
      isSafe
        ? txSafeLeverageDown({
            market,
            aleData,
            sell: parseUnits(amount, decimals),
            extraDola: 0n,
            slippagePerc: slippage,
            repayAll: !isExit,
            // what it's sized again to can't fall short of what the dialog shows
            shownMinOut: safe.isLoading ? undefined : safe.plan?.minOut,
          })
        : txLeverageDown(market, aleData, amount, minDolaOut, "0", slippage),
    );
    if (exitType && hash) askWhyBorrowerLeft({ market: market.address, account, exitType, txHash: hash });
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
            <SlippageInput
              value={slippage}
              onChange={setSlippage}
              hint={isSafe && supportsSwapRounds(market, aleData) ? SAFE_ROUNDS_SLIPPAGE_HINT : undefined}
            />

            <div className="space-y-1 rounded-xl border border-border/70 bg-muted/30 p-4">
              {!isExit && (
                <ImpactRow
                  label="Collateral sold"
                  value={`≈ ${formatNumber(shown.collateral, 4)} ${market.name}`}
                  loading={quoting}
                />
              )}
              <ImpactRow
                label="Quote"
                value={`≈ ${shown.collateral ? formatNumber(shown.dolaOut / shown.collateral, 4) : "n/a"} DOLA per ${market.underlying.symbol}`}
                loading={quoting}
              />
              <PriceImpactRow label="Price impact" impact={shown.impact} loading={quoting || dolaPriceLoading} />
              <ImpactRow
                label="DOLA from collateral sale"
                value={`≈ ${formatNumber(shown.dolaOut, 2)} (min ${formatNumber(shown.minDolaOut, 2)})`}
                loading={quoting}
              />
              <ImpactRow label="Debt repaid" value={`≈ ${formatNumber(shown.debtRepaid, 2)}`} loading={quoting} />
              <ImpactRow
                label="DOLA sent to your wallet"
                value={`≈ ${formatNumber(shown.toWallet, 2)}`}
                loading={quoting}
              />
            </div>

            <PositionSummary
              market={market}
              position={position}
              depositsDelta={-shown.collateral}
              debtDelta={-shown.debtRepaid}
              accountDbr={accountDbr}
            />

            {error && (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
            )}
            <PriceImpactWarning impact={shown.impact} />
            {!error && !shortfall && <SwapRiskConfirmation risks={swapRisk} confirmation={swapConfirmation} />}
            {shortfall && (
              <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
                Selling all your {market.name} wouldn&apos;t repay your whole debt at the current quote.
                Repay part of it from your wallet first, then clear the rest.
              </p>
            )}
            {safeLeavesDebt && (
              <p className="rounded-lg bg-warning/10 px-3 py-2 text-sm text-warning">
                At the Safe&apos;s swap prices this repays ≈ {formatNumber(shown.debtRepaid, 2)} of your{" "}
                {formatNumber(position.debt, 2)} DOLA debt: the rest stays to repay from your Safe afterwards.
              </p>
            )}
            {safeParams && !error && !shortfall && (
              <SafeRoundsNote direction="down" plan={safe.plan} error={safe.error} isLoading={safe.isLoading} />
            )}

            <Button
              className="w-full"
              size="lg"
              disabled={
                quoting || !!error || isPending || minDolaOut <= 0 || shortfall || waitingForSafePlan || !!safe.error ||
                !swapConfirmation.ok
              }
              onClick={submit}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> {waitingForSafe ? "Waiting for your Safe…" : copy.pending}
                </>
              ) : quoting ? (
                "Fetching quote…"
              ) : waitingForSafePlan ? (
                "Sizing the Safe's looping rounds…"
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
