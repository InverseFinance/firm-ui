"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AlertTriangle, Info, Zap } from "lucide-react";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AmountInput } from "@/components/markets/amount-input";
import { PositionSummary } from "@/components/markets/position-summary";
import { useDolaBalance } from "@/hooks/use-token-balance";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useDbrApprox } from "@/hooks/use-dbr-approx";
import { calcMaxBorrow } from "@/lib/firm-math";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  txDeposit,
  txWithdraw,
  txBorrow,
  txRepay,
  txDepositAndBorrow,
  txRepayAndWithdraw,
  txDepositAndBorrowWithDbr,
} from "@/lib/firm-tx";

type Mode = "d&b" | "deposit" | "borrow" | "r&w" | "repay" | "withdraw";

const MODES: { key: Mode; label: string }[] = [
  { key: "d&b", label: "Deposit & Borrow" },
  { key: "deposit", label: "Deposit" },
  { key: "borrow", label: "Borrow" },
  { key: "r&w", label: "Repay & Withdraw" },
  { key: "repay", label: "Repay" },
  { key: "withdraw", label: "Withdraw" },
];

const DURATION_PRESETS = [
  { days: 90, label: "3 months" },
  { days: 180, label: "6 months" },
  { days: 365, label: "12 months" },
  { days: 730, label: "24 months" },
];

const usesCollateral = (m: Mode) => m === "d&b" || m === "deposit" || m === "r&w" || m === "withdraw";
const usesDebt = (m: Mode) => m === "d&b" || m === "borrow" || m === "r&w" || m === "repay";
const isCollateralDeposit = (m: Mode) => m === "d&b" || m === "deposit";
const isDebtBorrow = (m: Mode) => m === "d&b" || m === "borrow";

function Msg({ tone, children }: { tone: "error" | "warn" | "info"; children: React.ReactNode }) {
  const styles = {
    error: "bg-destructive/10 text-destructive",
    warn: "bg-warning/10 text-warning",
    info: "bg-muted text-muted-foreground",
  }[tone];
  const Icon = tone === "info" ? Info : AlertTriangle;
  return (
    <div className={`flex items-start gap-2 rounded-lg px-3 py-2 text-sm ${styles}`}>
      <Icon className="mt-0.5 size-4 shrink-0" />
      <div>{children}</div>
    </div>
  );
}

function DbrAutoBuySection({
  enabled,
  onToggle,
  durationDays,
  onDuration,
  dbrNeeded,
  dbrCost,
  isEstimating,
  hasDbr,
}: {
  enabled: boolean;
  onToggle: (v: boolean) => void;
  durationDays: number;
  onDuration: (d: number) => void;
  dbrNeeded: number;
  dbrCost: number;
  isEstimating: boolean;
  hasDbr: boolean;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
      <label className="flex cursor-pointer items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-medium">
          <Zap className="size-4 text-primary" />
          Auto-buy DBR to cover the loan duration
        </span>
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="size-4 accent-[var(--color-primary)]"
        />
      </label>

      {enabled && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            {DURATION_PRESETS.map((p) => (
              <button
                key={p.days}
                type="button"
                onClick={() => onDuration(p.days)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  durationDays === p.days
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
            <div className="flex items-center gap-1.5">
              <Input
                inputMode="numeric"
                value={String(durationDays)}
                onChange={(e) => {
                  const v = parseInt(e.target.value || "0", 10);
                  if (!isNaN(v) && v >= 0 && v <= 3650) onDuration(v);
                }}
                className="h-7 w-20 px-2 text-xs tabular-nums"
              />
              <span className="text-xs text-muted-foreground">days</span>
            </div>
          </div>

          <div className="space-y-1 text-xs text-muted-foreground">
            <div className="flex justify-between">
              <span>DBR to buy</span>
              <span className="tabular-nums">
                {isEstimating ? "…" : `≈ ${shortenNumber(dbrNeeded, 2)} DBR`}
              </span>
            </div>
            <div className="flex justify-between">
              <span>DBR cost (added to your debt)</span>
              <span className="tabular-nums">
                {isEstimating ? "…" : `≈ ${shortenNumber(dbrCost, 2)} DOLA`}
              </span>
            </div>
            <p className="pt-1 italic">
              The DBR purchase is borrowed alongside your loan in the same transaction. You&apos;ll
              be asked to sign a permit, then confirm the transaction.
            </p>
          </div>
        </>
      )}

      {!enabled && !hasDbr && (
        <p className="text-xs text-muted-foreground">
          You currently hold no DBR — without it, your loan accrues a DBR deficit that can be
          force-replenished at a premium.
        </p>
      )}
    </div>
  );
}

export function BorrowForm({
  market,
  position,
  accountDbr,
  onDone,
}: {
  market: FirmMarket;
  position: FirmPosition;
  accountDbr: AccountDBR;
  onDone: () => void;
}) {
  const { isConnected } = useAccount();
  const dolaBalance = useDolaBalance();
  const { run, isPending } = useFirmAction(() => {
    setCol("");
    setDebt("");
    onDone();
  });

  const [mode, setMode] = useState<Mode>("d&b");
  const [col, setCol] = useState("");
  const [debt, setDebt] = useState("");
  const [durationDays, setDurationDays] = useState(365);
  // null = no explicit user choice → default ON when the user holds no DBR
  const [autoBuyChoice, setAutoBuyChoice] = useState<boolean | null>(null);

  const hasDbr = accountDbr.balance > 0;
  const autoBuyDbr = autoBuyChoice ?? !hasDbr;

  const colNum = parseFloat(col) || 0;
  const debtNum = parseFloat(debt) || 0;

  const borrowingNow = isDebtBorrow(mode) && debtNum > 0;
  const { approx, isLoading: isEstimating, isError: estimateFailed } = useDbrApprox(
    debt,
    durationDays,
    borrowingNow && autoBuyDbr,
  );
  const dbrCostNum = borrowingNow && autoBuyDbr ? (approx?.dolaForDbrWithSlippageNum ?? 0) : 0;

  // deltas for health preview (DBR cost is borrowed too, so it adds to debt)
  const depositsDelta = usesCollateral(mode) ? (isCollateralDeposit(mode) ? colNum : -colNum) : 0;
  const debtDelta = usesDebt(mode)
    ? isDebtBorrow(mode)
      ? debtNum + dbrCostNum
      : -debtNum
    : 0;

  // max values
  const maxBorrow = useMemo(
    () => calcMaxBorrow(market, position.deposits, position.debt, isCollateralDeposit(mode) ? colNum : 0),
    [market, position.deposits, position.debt, mode, colNum],
  );
  const maxWithdraw = useMemo(() => {
    if (position.debt > 0) {
      const floor = position.debt / (market.collateralFactor * market.price);
      return Math.max(0, position.deposits - floor) * 0.999;
    }
    return position.deposits;
  }, [position.deposits, position.debt, market.collateralFactor, market.price]);
  const maxRepay = Math.min(dolaBalance, position.debt);

  // validation
  const error = useMemo(() => {
    const newDebt = Math.max(0, position.debt + debtDelta);
    if (isDebtBorrow(mode) && debtNum > 0) {
      if (market.borrowPaused) return "Borrowing is paused for this market.";
      if (market.isPhasingOut) return "This market is phasing out — borrowing is disabled.";
      if (debtNum + dbrCostNum > market.leftToBorrow)
        return `Only ${shortenNumber(market.leftToBorrow, 2)} DOLA available to borrow right now${
          dbrCostNum > 0 ? " (incl. the auto-bought DBR cost)" : ""
        }.`;
      if (depositsDelta + position.deposits <= 0) return "Deposit collateral before borrowing.";
    }
    if (isCollateralDeposit(mode) && colNum > position.collateralBalance + 1e-9)
      return `Not enough ${market.name} in your wallet.`;
    if (mode === "withdraw" || mode === "r&w") {
      if (colNum > maxWithdraw + 1e-9) return "Amount exceeds your withdrawable collateral.";
    }
    if ((mode === "repay" || mode === "r&w") && debtNum > dolaBalance + 1e-9)
      return "Not enough DOLA in your wallet to repay.";
    if ((mode === "repay" || mode === "r&w") && debtNum > position.debt + 1e-9)
      return "Repay amount exceeds your debt.";
    if (newDebt > 0 && newDebt < market.minDebt)
      return `Resulting debt must be at least ${shortenNumber(market.minDebt, 0)} DOLA (or zero).`;
    // exceeds borrowing power
    const cl = (position.deposits + depositsDelta) * market.collateralFactor * market.price;
    if (newDebt > cl) return "This would exceed your borrowing power.";
    return null;
  }, [mode, colNum, debtNum, dbrCostNum, depositsDelta, debtDelta, position, market, dolaBalance, maxWithdraw]);

  const needsDbrWarning = borrowingNow && !autoBuyDbr && accountDbr.balance <= 0;
  const waitingForEstimate = borrowingNow && autoBuyDbr && (isEstimating || !approx);

  const hasInput = (usesCollateral(mode) && colNum > 0) || (usesDebt(mode) && debtNum > 0);
  const canSubmit = isConnected && hasInput && !error && !needsDbrWarning && !isPending && !waitingForEstimate;

  async function submit() {
    const label = MODES.find((m) => m.key === mode)!.label;
    const withAutoBuy = borrowingNow && autoBuyDbr && durationDays > 0;
    switch (mode) {
      case "deposit":
        return run(label, () => txDeposit(market, col));
      case "withdraw":
        return run(label, () => txWithdraw(market, col));
      case "borrow":
        return withAutoBuy
          ? run("Borrow + buy DBR", () => txDepositAndBorrowWithDbr(market, "0", debt, durationDays))
          : run(label, () => txBorrow(market, debt));
      case "repay":
        return run(label, () => txRepay(market, debt));
      case "d&b":
        return withAutoBuy
          ? run("Deposit, borrow & buy DBR", () =>
              txDepositAndBorrowWithDbr(market, col || "0", debt, durationDays),
            )
          : run(label, () => txDepositAndBorrow(market, col || "0", debt || "0"));
      case "r&w":
        return run(label, () => txRepayAndWithdraw(market, debt || "0", col || "0"));
    }
  }

  return (
    <div className="space-y-5">
      <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
        <TabsList className="grid h-auto w-full grid-cols-3 gap-1 bg-muted/60 p-1">
          {MODES.map((m) => (
            <TabsTrigger key={m.key} value={m.key} className="text-xs">
              {m.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <div className="space-y-4">
        {usesCollateral(mode) && (
          <AmountInput
            label={isCollateralDeposit(mode) ? `Deposit ${market.name}` : `Withdraw ${market.name}`}
            symbol={market.name}
            value={col}
            onChange={setCol}
            max={isCollateralDeposit(mode) ? position.collateralBalance : maxWithdraw}
            balanceLabel={
              isCollateralDeposit(mode)
                ? `Wallet: ${shortenNumber(position.collateralBalance, 4)}`
                : `Deposited: ${shortenNumber(position.deposits, 4)}`
            }
          />
        )}
        {usesDebt(mode) && (
          <AmountInput
            label={isDebtBorrow(mode) ? "Borrow DOLA" : "Repay DOLA"}
            symbol="DOLA"
            value={debt}
            onChange={setDebt}
            max={isDebtBorrow(mode) ? maxBorrow : maxRepay}
            balanceLabel={
              isDebtBorrow(mode)
                ? `Max: ${shortenNumber(maxBorrow, 2)}`
                : `Debt: ${shortenNumber(position.debt, 2)}`
            }
          />
        )}
      </div>

      {isDebtBorrow(mode) && (
        <DbrAutoBuySection
          enabled={autoBuyDbr}
          onToggle={setAutoBuyChoice}
          durationDays={durationDays}
          onDuration={setDurationDays}
          dbrNeeded={approx?.dbrNeededNum ?? 0}
          dbrCost={approx?.dolaForDbrWithSlippageNum ?? 0}
          isEstimating={isEstimating}
          hasDbr={hasDbr}
        />
      )}

      {error && <Msg tone="error">{error}</Msg>}
      {!error && borrowingNow && autoBuyDbr && estimateFailed && (
        <Msg tone="warn">
          Could not estimate the DBR cost (RPC unreachable). Check your connection or RPC
          configuration — the transaction is blocked until an estimate is available.
        </Msg>
      )}
      {!error && needsDbrWarning && (
        <Msg tone="warn">
          You need DBR to borrow at a fixed rate. Enable auto-buy above, or acquire DBR first.
        </Msg>
      )}
      {!error && borrowingNow && autoBuyDbr && dbrCostNum > 0 && (
        <Msg tone="info">
          The {shortenNumber(dbrCostNum, 2)} DOLA cost of the auto-bought DBR is added to your debt.
        </Msg>
      )}

      <PositionSummary
        market={market}
        position={position}
        depositsDelta={depositsDelta}
        debtDelta={debtDelta}
      />

      {!isConnected ? (
        <ConnectButton.Custom>
          {({ openConnectModal }) => (
            <Button className="w-full" size="lg" onClick={openConnectModal}>
              Connect Wallet
            </Button>
          )}
        </ConnectButton.Custom>
      ) : (
        <Button className="w-full" size="lg" disabled={!canSubmit} onClick={submit}>
          {isPending
            ? "Confirming…"
            : waitingForEstimate && hasInput
              ? "Estimating DBR cost…"
              : MODES.find((m) => m.key === mode)!.label}
        </Button>
      )}

      {market.govLink && market.isGovTokenCollateral && (
        <p className="text-center text-xs text-muted-foreground">
          {market.name} keeps its governance rights while deposited.{" "}
          <Link href={market.govLink} className="text-primary hover:underline">
            Learn more
          </Link>
        </p>
      )}
    </div>
  );
}
