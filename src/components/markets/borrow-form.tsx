"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { formatUnits, isAddressEqual, parseUnits, type Address, type Hash } from "viem";
import { AlertTriangle, Calculator, Info, Layers, Loader2, Settings2, TrendingDown, TrendingUp, Zap } from "lucide-react";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { AmountInput } from "@/components/markets/amount-input";
import { AssetIcon, TokenLogo } from "@/components/markets/asset-icon";
import { InfoTip } from "@/components/markets/info-tip";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ZapInModal } from "@/components/markets/zap-in-modal";
import { PositionSummary } from "@/components/markets/position-summary";
import { SafeRoundsNote } from "@/components/markets/safe-rounds-note";
import { DepositOnBehalf, useRecipient } from "@/components/markets/deposit-on-behalf";
import {
  LeverageSlider,
  SlippageInput,
  SAFE_ROUNDS_SLIPPAGE_HINT,
  ImpactRow,
  PriceImpactRow,
  PriceImpactWarning,
  SwapRiskConfirmation,
  swapRisks,
  useSwapRiskConfirmation,
  formatPriceImpactPerc,
  formatPriceImpactUsd,
  priceImpactTone,
} from "@/components/markets/leverage-controls";
import { useAllowance, useDolaBalance, useDolaBalanceRaw, useNativeBalance } from "@/hooks/use-token-balance";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useDbrApprox } from "@/hooks/use-dbr-approx";
import { useDolaMarketPrice, useDbrPrice } from "@/hooks/use-markets";
import {
  useAleData,
  useAleUnderlying,
  useLeverageUpImpact,
  useLeverageDownImpact,
  useSafeDbrCost,
  useSafeLeverageDownPlan,
  useSafeLeverageUpPlan,
  type AleUnderlying,
} from "@/hooks/use-ale";
import { useCanBatch, useMultisig } from "@/hooks/use-multisig";
import { ADDRESSES, ALE_V6 } from "@/config/addresses";
import {
  activeMerklBorrowApr,
  calcMaxBorrow,
  calcNewHealth,
  calculateNetApy,
  estimatedLeverage,
  marketNetApy,
  marketSupplyApy,
  swapReferencePrice,
} from "@/lib/firm-math";
import { formatLeverage, formatNumber, shortAddress, shortenNumber } from "@/lib/format";
import { isPtMatured } from "@/lib/markets";
import { cn } from "@/lib/utils";
import {
  txDeposit,
  txWithdraw,
  txBorrow,
  txRepay,
  txDepositAndBorrow,
  txRepayAndWithdraw,
  txDepositAndBorrowWithDbr,
  txSellDbrAndRepay,
  txSellDbrRepayAndWithdraw,
  minDolaForDbrSale,
  txDepositNative,
  txWithdrawNative,
  txDepositNativeAndBorrow,
  txDepositNativeAndBorrowWithDbr,
  txRepayAndWithdrawNative,
} from "@/lib/firm-tx";
import {
  txLeverageUp,
  txLeverageDown,
  defaultAleSlippage,
  maxLeverage,
  getCollateralToCoverDebt,
  coverDebtMarginText,
  ptLeverageQuoteError,
  swapPriceImpact,
  type LeverageDepositAsset,
} from "@/lib/firm-ale";
import {
  aggregatorsName,
  safeMaxBoostBorrow,
  supportsSafeLeverage,
  supportsSwapRounds,
  txSafeLeverageDown,
  txSafeLeverageUp,
} from "@/lib/firm-safe-leverage";
import { METAMASK_DELEGATOR, METAMASK_SWITCH_BACK_GUIDE } from "@/lib/eip7702";
import type { ExitType } from "@/lib/feedback";
import { askWhyBorrowerLeft } from "@/lib/feedback-client";

type Mode = "d&b" | "deposit" | "borrow" | "r&w" | "repay" | "withdraw";

const MODES: { key: Mode; label: string }[] = [
  { key: "d&b", label: "Deposit & Borrow" },
  { key: "deposit", label: "Deposit" },
  { key: "borrow", label: "Borrow" },
  { key: "r&w", label: "Repay & Withdraw" },
  { key: "repay", label: "Repay" },
  { key: "withdraw", label: "Withdraw" },
];

// lowest leverage the slider offers — below that there is nothing to boost
const MIN_LEVERAGE = 1.01;
// a resulting borrowing limit at or above this % is refused: no room left before liquidation
const MAX_BORROWING_LIMIT_PERC = 99.98;
// DOLA market price under which the leverage card notes that its yields count DOLA at $1
const DOLA_DEPEG_NOTE_PRICE = 0.995;

const DURATION_PRESETS = [
  { days: 30, label: "1 month" },
  { days: 90, label: "3 months" },
  { days: 180, label: "6 months" },
  { days: 365, label: "12 months" },
];

// eslint-disable-next-line @next/next/no-img-element
const DolaIcon = ({ size = 16 }: { size?: number }) => (
  <img src="/tokens/dola.png" alt="DOLA" width={size} height={size} className="inline-block shrink-0 rounded-full" />
);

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

/** Under the button of an action that needs an approval, when the wallet batches: it's in the same transaction. */
function BatchedApprovalNote({ symbol }: { symbol: string }) {
  return (
    <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
      <Layers className="size-3.5 shrink-0" />
      Includes the {symbol} approval: one transaction to sign
    </p>
  );
}

/**
 * Why an EOA with an EIP-7702 delegation can't borrow, and its ways out: rather
 * than a governance whitelisting, another wallet, or revoking the delegation
 * (MetaMask's own steps when it's MetaMask's smart account).
 */
function DelegatedAccountNote({ delegate }: { delegate: Address }) {
  const isMetaMask = isAddressEqual(delegate, METAMASK_DELEGATOR);
  return (
    <>
      This account is {isMetaMask ? "a MetaMask smart account" : "a smart account"} (EIP-7702 delegation
      {!isMetaMask && (
        <>
          {" "}to{" "}
          <a
            href={`https://etherscan.io/address/${delegate}`}
            target="_blank"
            rel="noreferrer"
            title={delegate}
            className="font-mono font-medium underline"
          >
            {shortAddress(delegate, 4, false)}
          </a>
        </>
      )}
      ), and FiRM doesn&apos;t allow borrowing from non-whitelisted smart accounts, so borrowing is disabled. To
      borrow, use another wallet, or{" "}
      {isMetaMask ? (
        <>
          <a href={METAMASK_SWITCH_BACK_GUIDE} target="_blank" rel="noreferrer" className="font-medium underline">
            switch it back to a standard account
          </a>{" "}
          in MetaMask
        </>
      ) : (
        "revoke the delegation in your wallet"
      )}{" "}
      if you don&apos;t need its smart-account features. You can still deposit, repay and withdraw.
    </>
  );
}

/** An amount input as base units, 0 while it's mid-typing (e.g. "1.") or empty. */
function toUnits(value: string, decimals: number): bigint {
  try {
    return parseUnits(value || "0", decimals);
  } catch {
    return 0n;
  }
}

/** A collateral amount as an input string, at 6 places at most. */
function toAmountInput(value: number, decimals: number): string {
  const places = Math.min(decimals, 6);
  const fixed = value.toFixed(places);
  return places > 0 ? fixed.replace(/\.?0+$/, "") : fixed;
}

/** A derived (non-balance) amount as 18-decimal raw units. `BigInt()` throws on a
 *  fractional number, which `x * 1e18` is whenever x is below ~0.009, so floor it. */
function toRaw18(value: number): bigint {
  return Number.isFinite(value) && value > 0 ? BigInt(Math.floor(value * 1e18)) : 0n;
}

/** Round down to the nearest `precision` (100 or 1000). */
/** Input that lets the user type a DOLA borrow amount and reverse-calculates the leverage level. */
function DolaBoostInput({
  levDola,
  leverageLevel,
  currentLevel,
  equityDola,
  maxLevel,
  dolaOverride,
  autoRound,
  onDolaOverride,
  onAutoRoundChange,
  onLeverageChange,
}: {
  levDola: number;
  leverageLevel: number;
  /** the position's level before any boost — the floor of the range */
  currentLevel: number;
  /** equity in DOLA terms; each unit of it buys one step of leveraged level */
  equityDola: number;
  maxLevel: number;
  dolaOverride: string | null;
  autoRound: boolean;
  onDolaOverride: (v: string | null) => void;
  onAutoRoundChange: (v: boolean) => void;
  onLeverageChange: (lev: number) => void;
}) {
  // levDola already carries the rounding — it was applied before the collateral
  // was priced, so the two always describe the same trade
  const autoValue = levDola;
  const effectiveDola = dolaOverride !== null
    ? (parseFloat(dolaOverride) || 0)
    : autoValue;
  // Once typed in, the raw override wins (including an empty string, so clearing
  // the field stays cleared). Until then the slider-derived amount shows — and it
  // keeps showing on focus rather than blanking the field out from under a click.
  const displayValue =
    dolaOverride !== null ? dolaOverride : autoValue > 0 ? autoValue.toFixed(0) : "";

  // Borrowing keeps equity flat, so every `equityDola` borrowed moves the level
  // up by exactly one: level = current + borrowed ÷ equity.
  const displayLev = equityDola > 0 ? currentLevel + effectiveDola / equityDola : leverageLevel;

  const applyDola = (raw: string) => {
    const dolaNum = parseFloat(raw) || 0;
    if (equityDola > 0) {
      const newLev = Math.min(maxLevel, Math.max(currentLevel, currentLevel + dolaNum / equityDola));
      onLeverageChange(newLev);
    }
  };

  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <label className="text-xs font-bold text-foreground">DOLA borrowed for the boost:</label>
        <div className="relative">
          <input
            type="text"
            inputMode="decimal"
            placeholder="0"
            value={displayValue}
            onChange={(e) => {
              const raw = e.target.value.replace(/[^0-9.]/g, "");
              onDolaOverride(raw);
              applyDola(raw);
            }}
            className="w-full rounded-lg border border-border bg-background px-3 py-2 pr-28 text-sm tabular-nums outline-none transition-colors focus:border-primary"
          />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-1.5 text-xs text-muted-foreground pointer-events-none">
            <DolaIcon size={14} />
            DOLA
          </span>
        </div>
      </div>
      {/* always active for now */}
      {/* <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none">
        <input
          type="checkbox"
          checked={autoRound}
          onChange={(e) => onAutoRoundChange(e.target.checked)}
          className="rounded border-border"
        />
        Auto-round borrowed amount
      </label> */}
    </div>
  );
}

/** Which asset a leverage-up's initial deposit is paid in, when there's a choice. */
function DepositAssetPicker({
  assets,
  value,
  onChange,
  market,
  underlying,
}: {
  assets: LeverageDepositAsset[];
  value: LeverageDepositAsset;
  onChange: (asset: LeverageDepositAsset) => void;
  market: FirmMarket;
  underlying: AleUnderlying | null;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="font-bold text-foreground">Deposit asset:</span>
      {assets.map((a) => (
        <button
          key={a}
          type="button"
          onClick={() => onChange(a)}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-medium transition-colors",
            value === a
              ? "border-primary bg-primary/15 text-primary"
              : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
          )}
        >
          {a === "collateral" ? (
            <AssetIcon market={market} size={14} />
          ) : a === "dola" ? (
            <DolaIcon size={14} />
          ) : (
            <TokenLogo src={underlying?.image} symbol={underlying?.symbol ?? ""} size={14} />
          )}
          {a === "collateral" ? market.name : a === "dola" ? "DOLA" : underlying?.symbol}
        </button>
      ))}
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
  signsPermit = true,
  safeDbr,
}: {
  enabled: boolean;
  onToggle: (v: boolean) => void;
  durationDays: number;
  onDuration: (d: number) => void;
  dbrNeeded: number;
  dbrCost: number;
  isEstimating: boolean;
  hasDbr: boolean;
  /** an EOA signs the helper's permit; a Safe borrows the cost and buys the DBR in its own batch */
  signsPermit?: boolean;
  safeDbr: ReturnType<typeof useSafeDbrCost>;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const wasEnabled = useRef(enabled);

  // open modal on first activation
  useEffect(() => {
    if (enabled && !wasEnabled.current) setModalOpen(true);
    wasEnabled.current = enabled;
  }, [enabled]);

  const durationLabel =
    DURATION_PRESETS.find((p) => p.days === durationDays)?.label ?? `${durationDays}d`;

  return (
    <>
      <div className="rounded-xl border border-border/70 bg-muted/30 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <label className="flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => onToggle(e.target.checked)}
              className="size-4 accent-[var(--color-primary)]"
            />
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <Zap className="size-4 text-primary" />
              Auto-buy DBR
            </span>
          </label>

          {enabled && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <Settings2 className="size-3" />
              Adjust
            </button>
          )}
        </div>

        {enabled && (
          <p className="mt-1.5 text-xs tabular-nums text-muted-foreground">
            {isEstimating
              ? "Estimating…"
              : <>Cost to cover <b>{durationLabel}</b>: ≈{shortenNumber(dbrNeeded, 2)} DBR, <b>paid by ≈{shortenNumber(dbrCost, 2)} DOLA added to debt</b></>}
            {safeDbr.aero && (
              <>
                {safeDbr.spend !== undefined && ` Expected spend ≈${shortenNumber(safeDbr.spend, 4)} DOLA.`}
                {" Any unspent DOLA stays in your Safe and is still owed."}
              </>
            )}
          </p>
        )}

        {!enabled && !hasDbr && (
          <p className="mt-1.5 text-xs text-warning font-bold">
            You need <Link href="/my-credits" target="_blank" className="underline">borrowing credits (DBR token)</Link>, get DBR manually or enable auto-buy DBR
          </p>
        )}
      </div>

      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Zap className="size-5 text-primary" />
              Auto-buy DBR
            </DialogTitle>
            <DialogDescription>
              Choose how long you want the borrowed DBR to cover your loan.
              The cost is added to your debt in the same transaction.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <p className="mb-2 text-sm font-medium">Duration</p>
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
            </div>

            <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">DBR to buy</span>
                <span className="font-medium tabular-nums">
                  {isEstimating ? "…" : `≈ ${shortenNumber(dbrNeeded, 2)} DBR`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">{safeDbr.aero ? "Borrowed for DBR (max spend)" : "Cost (added to debt)"}</span>
                <span className="font-medium tabular-nums">
                  {isEstimating ? "…" : `≈ ${shortenNumber(dbrCost, 2)} DOLA`}
                </span>
              </div>
            </div>

            <p className="text-xs italic text-muted-foreground">
              The DBR purchase is borrowed alongside your loan in the same transaction.
              {signsPermit
                ? " You'll be asked to sign a permit, then confirm the transaction."
                : " Your Safe buys it in the same batch."}
              {safeDbr.aero && " Any unspent DOLA stays in your Safe and is still owed."}
            </p>
          </div>

          <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                onToggle(false);
                setModalOpen(false);
              }}
            >
              Cancel auto-buy
            </Button>
            <Button size="sm" onClick={() => setModalOpen(false)}>
              OK
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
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
  const { address, isConnected } = useAccount();
  const dolaBalance = useDolaBalance();
  const dolaRaw = useDolaBalanceRaw();
  // DOLA's market price: sizing falls back to $1 while it loads, the price impact waits for it
  const { price: dolaMarketPrice, isLoading: dolaPriceLoading } = useDolaMarketPrice();
  const dolaPrice = dolaMarketPrice ?? 1;
  const { aleData } = useAleData(market);
  // vault collateral whose ALE swaps the underlying: leverage can take the underlying too
  const underlying = useAleUnderlying(market, aleData);
  // FiRM blocks borrowing from contracts unless whitelisted
  const { hasCode, delegatedTo, isMultisig, isWhitelisted, isSafe, canSignPermits } = useMultisig(market.borrowController);
  const isNotWhitelistedContract = hasCode && !isWhitelisted;
  // approvals go in the same transaction as the action (lib/tx-send)
  const canBatch = useCanBatch();
  const { run: runTx, isPending, waitingForSafe } = useFirmAction(() => {
    // reset every typed input and toggle after a successful transaction
    setCol("");
    setDebt("");
    setDbrSellAmount("");
    setSellDbr(false);
    setUseLeverage(false);
    levWasEnabled.current = false;
    setAutoBuyChoice(false);
    // the next deposit shouldn't land in someone else's position by default
    setOnBehalf(false);
    setRecipientInput("");
    // a leverage deposit may have come out of the underlying's wallet balance
    underlying?.refetchBalance();
    onDone();
  }, { market });

  const [mode, setMode] = useState<Mode>("d&b");
  const [col, setCol] = useState("");
  const [debt, setDebt] = useState("");
  // Deposit tab only: send the deposit to another account's position instead
  const [onBehalf, setOnBehalf] = useState(false);
  const [recipientInput, setRecipientInput] = useState("");
  const onBehalfActive = mode === "deposit" && onBehalf;
  const recipient = useRecipient(onBehalfActive ? recipientInput : "", address);
  // your own position stays as it is unless the "recipient" turns out to be you
  const depositingForOther = onBehalfActive && !(recipient.status === "ok" && recipient.isSelf);
  const [durationDays, setDurationDays] = useState(90);
  const [zapOpen, setZapOpen] = useState(false);
  const [autoBuyChoice, setAutoBuyChoice] = useState(false);
  // sell DBR alongside a repayment
  const [sellDbr, setSellDbr] = useState(false);
  const [dbrSellAmount, setDbrSellAmount] = useState("");
  // leverage
  const [useLeverage, setUseLeverage] = useState(false);
  const [levModalOpen, setLevModalOpen] = useState(false);
  const [delevModalOpen, setDelevModalOpen] = useState(false);
  const levWasEnabled = useRef(false);
  // "Cover full debt" sizes a deleverage sale by quoting, so it runs async. It
  // records the amount it filled: `coveredAt` when that repays the whole debt,
  // `shortfallAt` when even selling everything falls short
  const [coverDebt, setCoverDebt] = useState<{
    pending: boolean;
    error?: string;
    coveredAt?: string;
    shortfallAt?: string;
  }>({
    pending: false,
  });
  const coverDebtReq = useRef(0);
  const handleLeverageToggle = (v: boolean, isUp: boolean) => {
    // a sizing still in flight belongs to the mode being left
    coverDebtReq.current++;
    setCoverDebt({ pending: false });
    setUseLeverage(v);
    // the settings modal opens on first enable only
    if (v && isUp && !levWasEnabled.current) {
      // no collateral in the wallet: default to the other deposit asset the user holds
      if (position.collateralBalance <= 0) {
        if (canDepositDola && dolaBalance > 0) setDepositAsset("dola");
        else if (underlying && underlying.balance > 0) setDepositAsset("underlying");
      }
      setLevModalOpen(true);
    }
    // without debt there's no level to bring down, the plain sale fields do
    if (v && !isUp && !levWasEnabled.current && position.debt > 0 && position.deposits > 0) {
      setDelevModalOpen(true);
    }
    levWasEnabled.current = v;
  };
  const [leverageLevel, setLeverageLevel] = useState(1);
  // when the user manually types a DOLA amount, we store it here so the display
  // doesn't get overwritten by the hook-derived levDola
  const [dolaOverride, setDolaOverride] = useState<string | null>(null);
  const [autoRoundDola, setAutoRoundDola] = useState(true);
  // wrap setLeverageLevel: when driven by slider, clear the dolaOverride
  const setLeverageFromSlider = (lev: number) => {
    setDolaOverride(null);
    setLeverageLevel(lev);
  };
  const [aleSlippage, setAleSlippage] = useState(() => defaultAleSlippage(market));
  // leverage initial deposit asset: the collateral, DOLA (DOLA-LP markets) or the vault's underlying
  const [depositAsset, setDepositAsset] = useState<LeverageDepositAsset>("collateral");
  // WETH market: operate in native ETH (default, like the legacy app) or WETH
  const isWethMarket = !!market.underlying?.isWrappedChainCoin;
  const [useNativeEth, setUseNativeEth] = useState(isWethMarket);
  const ethBalance = useNativeBalance();

  const hasDbr = accountDbr.balance > 0;
  const autoBuyDbr = autoBuyChoice;

  const colNum = parseFloat(col) || 0;
  const debtNum = parseFloat(debt) || 0;
  const slipFactor = 1 - (parseFloat(aleSlippage) || 0) / 100;

  // --- leverage availability & impact -------------------------------------
  const leverageAvailable =
    !!aleData?.hasAleFeat &&
    !market.isLeverageComingSoon &&
    !market.isLeverageSuspended;
  // A Safe can't sign the ALE's permits: where the ALE converts without a swap,
  // it reaches the same leverage in batched rounds instead (lib/firm-safe-leverage)
  const safeLeverage = isSafe && supportsSafeLeverage(market, aleData);
  const leverageAccountBlock =
    canSignPermits || safeLeverage
      ? null
      : isSafe
        ? "Not supported for Safe multisigs on this market: a Safe can leverage DOLA-LP markets and markets swapping through KyberSwap or Enso, not Pendle's."
        : "Not supported for this smart-contract wallet: leverage needs a permit it can't sign.";
  // leverage borrows DOLA from this market, so an exhausted one can't be levered
  const noDolaToBorrow = (market.leftToBorrow ?? 0) < 1;
  // a matured PT is only redeemed, no longer sold: leverage can't buy any (Pendle has
  // no route), while deleverage redeems it
  const ptMatured = isPtMatured(market);
  const leverageUpAllowed =
    leverageAvailable && !leverageAccountBlock && !market.borrowPaused && !market.isPhasingOut && !noDolaToBorrow && !ptMatured;
  // native mode and leverage are mutually exclusive (like the legacy app); a deposit
  // on behalf also needs WETH, the native-ETH helper only deposits for the sender.
  // The helper's native flows take permits, so a Safe deposits WETH
  const nativeAvailable = isWethMarket && canSignPermits;
  const nativeActive = nativeAvailable && useNativeEth && !useLeverage && !onBehalfActive;
  const leverageUpActive = useLeverage && leverageUpAllowed && mode === "d&b" && !nativeActive;
  const leverageDownActive =
    useLeverage && leverageAvailable && !leverageAccountBlock && mode === "r&w" && !nativeActive;

  // DOLA-LP markets can take DOLA itself as the initial leverage deposit
  const canDepositDola = !!market.isAleWithoutSwap && !!aleData?.isTransformToDola;
  const depositIsDola = leverageUpActive && canDepositDola && depositAsset === "dola";
  // vault markets whose ALE swaps the underlying can take the underlying (ex: SwanUSD)
  const depositIsUnderlying = leverageUpActive && !!underlying && depositAsset === "underlying";
  const depositAssets: LeverageDepositAsset[] = [
    "collateral",
    ...(canDepositDola ? (["dola"] as const) : []),
    ...(underlying ? (["underlying"] as const) : []),
  ];
  // the asset the collateral input is actually in
  const inputAsset: LeverageDepositAsset = depositIsDola ? "dola" : depositIsUnderlying ? "underlying" : "collateral";
  // a typed amount is an amount of one asset: switching asset (picker, leverage
  // toggle, tab) clears it rather than reading it as the other one
  const prevInputAsset = useRef(inputAsset);
  useEffect(() => {
    if (prevInputAsset.current !== inputAsset) setCol("");
    prevInputAsset.current = inputAsset;
  }, [inputAsset]);
  // an underlying deposit can only be sized once the vault's rate is in
  const underlyingRateLoading = depositIsUnderlying && underlying?.exRate === undefined;

  // The initial deposit in collateral units. A DOLA one is valued at the oracle price
  // here (the exact pool conversion is async and only needed for the impact), an
  // underlying one at the vault's rate (the helper deposits it into the vault).
  const initialCollateral = depositIsDola
    ? (colNum * dolaPrice) / (market.price || 1)
    : depositIsUnderlying
      ? underlying?.exRate
        ? colNum / underlying.exRate
        : 0
      : colNum;

  // The max leverage depends on the position, not only on the collateral factor:
  // leverage applies to the resulting collateral (deposits + initial deposit) while
  // the debt already borrowed keeps eating the credit line — so an existing position
  // lowers the reachable max.
  const baseColForLeverage =
    position.deposits > 0 ? position.deposits + initialCollateral : initialCollateral;
  const maxLev = useMemo(() => {
    const aleMax = maxLeverage(market, baseColForLeverage, position.debt, true, dolaPrice, parseFloat(aleSlippage) || 0);
    if (!safeLeverage) return aleMax;
    // a Safe gets no further than its rounds take it (SAFE_MAX_ROUNDS of them, fewer
    // when they swap): the multiplier on the deposits' worth, the equity staying put
    const worth = baseColForLeverage * (market.price || 0);
    if (worth <= position.debt) return 1;
    const safeBorrow = safeMaxBoostBorrow(
      market,
      baseColForLeverage,
      position.debt,
      aleSlippage,
      supportsSwapRounds(market, aleData),
    );
    return Math.min(aleMax, Math.floor(((worth + safeBorrow * (dolaPrice || 1)) / worth) * 100) / 100);
  }, [market, baseColForLeverage, position.debt, dolaPrice, aleSlippage, safeLeverage, aleData]);
  const canLeverageUp = maxLev > MIN_LEVERAGE;

  // The control works in the position's *leveraged level* (deposits ÷ equity),
  // not a multiplier on current deposits. Borrowing DOLA and swapping it to
  // collateral adds assets and debt in equal measure, so equity doesn't move and
  // the level scales exactly with deposits. That makes the two scales trivially
  // related: the ALE's multiplier is targetLevel ÷ currentLevel, and the highest
  // reachable level is maxMultiplier × currentLevel.
  const baseWorthUsd = baseColForLeverage * (market.price || 0);
  const currentLevel = estimatedLeverage(baseWorthUsd, position.debt) ?? 1;
  const maxLevel = maxLev * currentLevel;
  // equity in DOLA terms — the denominator turning a borrow amount into a level
  const equityDola = Math.max(0, baseWorthUsd - position.debt) / (dolaPrice || 1);
  const levMultiplier = currentLevel > 0 ? leverageLevel / currentLevel : 1;
  // Sitting at the current level (1x on a fresh position) is not a boost: nothing
  // is borrowed and there is no trade to quote. The slider snaps to 0.01 steps, so
  // its floor can round to a hair above the current level — half a step of
  // tolerance keeps that from borrowing a few DOLA for nothing, while still
  // letting the first real notch through.
  const hasLeverageBoost = leverageLevel > currentLevel + 0.005;

  // A hand-typed borrow amount is quoted as-is rather than derived from the
  // level, so the quote and the position preview describe the trade that will
  // actually be sent. Debounced: the aggregator shouldn't see every keystroke.
  const dolaOverrideNum = dolaOverride !== null ? parseFloat(dolaOverride) || 0 : 0;
  const [debouncedOverride, setDebouncedOverride] = useState(0);
  useEffect(() => {
    const id = setTimeout(() => setDebouncedOverride(dolaOverrideNum), 400);
    return () => clearTimeout(id);
  }, [dolaOverrideNum]);
  // still settling → keep the loaders up rather than showing a stale quote
  const overrideSettling = dolaOverrideNum !== debouncedOverride;

  // the range moves with the inputs and the position: keep the chosen level in it
  useEffect(() => {
    setLeverageLevel((lv) => Math.min(Math.max(lv, currentLevel), Math.max(currentLevel, maxLevel)));
  }, [currentLevel, maxLevel]);

  useEffect(() => {
    handleLeverageToggle(false, false);
    setOnBehalf(false);
    setRecipientInput("");
  }, [mode])

  const { impact: upImpact, isLoading: upLoading } = useLeverageUpImpact(
    market,
    aleData,
    levMultiplier,
    position.deposits,
    // collateral units, or the raw DOLA input when depositIsDola — the impact fn
    // converts the DOLA deposit via the Curve pool calc, and the final LP-out
    // estimate covers the total DOLA converted (new debt + deposit)
    depositIsDola ? colNum : initialCollateral,
    aleSlippage,
    dolaPrice,
    canLeverageUp && leverageUpActive && hasLeverageBoost && !underlyingRateLoading,
    depositIsDola,
    debouncedOverride,
    // round up mid-range, down at the top where rounding up would overshoot
    autoRoundDola ? (leverageLevel < maxLevel ? "up" : "down") : null,
  );

  const { impact: downImpact, isLoading: downLoading } = useLeverageDownImpact(
    market,
    aleData,
    colNum,
    aleSlippage,
    dolaPrice,
    leverageDownActive && colNum > 0,
  );

  // the slider commits on release, so a pending quote is the only stale case
  // No boost means no query runs — and a disabled query keeps reporting its
  // previous data as placeholder, which would otherwise leave the loaders up.
  // (only while leveraging up: the level and a typed amount outlive a switch to
  // deleverage, where the collateral input re-keys the idle query)
  const upPending = leverageUpActive && canLeverageUp && hasLeverageBoost && (upLoading || overrideSettling);

  const isValidLeverageUp = canLeverageUp && leverageUpActive && hasLeverageBoost;
  const quotedLevDola = isValidLeverageUp ? (upImpact?.dolaAmount ?? 0) : 0;
  // A Safe's rounds are sized for the level's amount, which is quoted again every 12s
  // and can come back a rounding step off: that would size them all over again,
  // sometimes before they're done. So for a Safe it follows the quote when an input
  // changes, not when it's only quoted again
  const levInputs = [
    market.address, leverageLevel.toFixed(2), initialCollateral, colNum, depositIsDola, depositIsUnderlying,
    aleSlippage, autoRoundDola, position.deposits, position.debt,
  ].join("|");
  const [heldLevDola, setHeldLevDola] = useState<{ inputs: string; dola: number } | null>(null);
  useEffect(() => {
    if (!safeLeverage || upPending || !(quotedLevDola > 0)) return;
    setHeldLevDola((held) => (held?.inputs === levInputs && held.dola > 0 ? held : { inputs: levInputs, dola: quotedLevDola }));
  }, [safeLeverage, upPending, quotedLevDola, levInputs]);
  const levDola = safeLeverage && heldLevDola?.inputs === levInputs ? heldLevDola.dola : quotedLevDola;
  // The effective DOLA amount for the transaction:
  // - manual input → exact typed value
  // - slider/leverage input with auto-round → rounded value
  // - slider/leverage input without auto-round → raw hook value
  const effectiveLevDola = isValidLeverageUp
    ? dolaOverride !== null
      ? (parseFloat(dolaOverride) || 0)
      : levDola
    : 0;
  // in the DOLA-deposit case the impact's collateral estimate already covers the
  // total conversion (borrowed DOLA + deposited DOLA), via the Curve pool calc

  // Auto-rounding can take a small boost down to zero DOLA. Nothing borrowed means
  // nothing swapped, so no collateral arrives either — without this the preview
  // shows collateral appearing from nowhere and the leverage going *down*.
  // (A DOLA initial deposit is still converted, boost or not.)
  const expectedCollateralAdded =
    isValidLeverageUp && (effectiveLevDola > 0 || depositIsDola)
      ? (upImpact?.collateralAmount ?? 0)
      : 0;
  const quote = isValidLeverageUp ? (effectiveLevDola + (depositIsDola ? colNum : 0)) / expectedCollateralAdded : 0;
  const minCollateralOut = expectedCollateralAdded * slipFactor;
  // collateral amounts get fewer places the cheaper a unit is
  const collateralDigits = market.price > 10_000 ? 4 : market.price > 2 ? 2 : 0;
  const downDolaOut = leverageDownActive ? (downImpact?.dolaAmount ?? 0) : 0;
  const minDolaOut = downDolaOut * slipFactor;

  // Price impact of the swap, on the amounts the tx sends (the trade the quote
  // describes): leverage sells the borrowed DOLA, plus a DOLA deposit converted
  // along with it, for collateral; deleverage sells collateral for DOLA.
  // the collateral valued at the oracle's price, a PT at Pendle's (swapReferencePrice)
  const swapRefPrice = swapReferencePrice(market);
  const upPriceImpact =
    isValidLeverageUp && !upPending && !upImpact?.oracleEstimate && dolaMarketPrice !== undefined
      ? swapPriceImpact(
          "up",
          effectiveLevDola + (depositIsDola ? colNum : 0),
          expectedCollateralAdded,
          swapRefPrice,
          dolaMarketPrice,
        )
      : undefined;
  const downPriceImpact =
    leverageDownActive && colNum > 0 && !downLoading && !downImpact?.oracleEstimate && dolaMarketPrice !== undefined
      ? swapPriceImpact("down", downDolaOut, colNum, swapRefPrice, dolaMarketPrice)
      : undefined;

  // --- a Safe's rounds ------------------------------------------------------
  // the same leverage as the ALE's, as one batch of rounds sized on the chain
  // (the quote above stays the estimate shown); its plan says whether it can go
  // the initial deposit's decimals: DOLA's, the underlying's or the collateral's
  const colDecimalsForTx = depositIsDola
    ? 18
    : depositIsUnderlying
      ? (underlying?.decimals ?? market.decimals ?? 18)
      : (market.decimals ?? 18);
  const safeUpParams = useMemo(
    () =>
      safeLeverage && leverageUpActive && hasLeverageBoost && effectiveLevDola > 0 && aleData
        ? {
            market,
            aleData,
            initialDeposit: toUnits(col, colDecimalsForTx),
            depositIsDola,
            depositIsUnderlying,
            borrow: toUnits(effectiveLevDola.toFixed(18), 18),
            dbrDays: autoBuyDbr && durationDays > 0 ? durationDays : undefined,
            slippagePerc: aleSlippage,
            minDebt: market.minDebt,
          }
        : null,
    [
      safeLeverage, leverageUpActive, hasLeverageBoost, effectiveLevDola, aleData, market, col, colDecimalsForTx,
      depositIsDola, depositIsUnderlying, autoBuyDbr, durationDays, aleSlippage,
    ],
  );
  const safeDownParams = useMemo(
    () =>
      // not while extra DOLA leaves the sale no debt: the form says so
      safeLeverage && leverageDownActive && colNum > 0 && aleData && (debtNum <= 0 || debtNum < position.debt - 1e-9)
        ? {
            market,
            aleData,
            sell: toUnits(col, market.decimals ?? 18),
            extraDola: toUnits(debt, 18),
            slippagePerc: aleSlippage,
          }
        : null,
    [safeLeverage, leverageDownActive, colNum, aleData, market, col, debt, debtNum, position.debt, aleSlippage],
  );
  // sized once the quote it follows has settled, not on every keystroke
  const safeUp = useSafeLeverageUpPlan(upPending ? null : safeUpParams);
  const safeDown = useSafeLeverageDownPlan(safeDownParams);
  const safePlan = safeUpParams ? safeUp : safeDownParams ? safeDown : null;
  // a Safe's rounds go once they're sized and their batch simulates: until then, as
  // their note says, there's nothing to send, nor to settle the settings on with OK
  const waitingForSafePlan =
    !!safePlan && !safePlan.error && (safePlan.isLoading || (!!safeUpParams && upPending) || !safePlan.plan);
  // a Safe swapping in rounds deposits each swap's minimum, what they give over it
  // staying in the Safe (lib/firm-safe-leverage): its plan's sum once sized, routed as
  // the Safe's swaps are, the quote's minimum until then
  // a Safe swapping in rounds (an aggregator market), either way
  const safeSwapRounds = safeLeverage && supportsSwapRounds(market, aleData);
  const safeSwapsUp = safeSwapRounds;
  const safeSwapsCollateral =
    safeSwapsUp && safeUp.plan?.swap && !safeUp.isLoading
      ? Number(formatUnits(safeUp.plan.minOut, market.decimals ?? 18))
      : undefined;
  const levColAdded = safeSwapsUp ? (safeSwapsCollateral ?? minCollateralOut) : expectedCollateralAdded;
  const safePlanNote = safePlan && (
    <SafeRoundsNote
      direction={safeUpParams ? "up" : "down"}
      plan={safePlan.plan}
      error={safePlan.error}
      isLoading={waitingForSafePlan}
    />
  );
  // a Safe's swaps go through routes still valid when its owners execute them, at a
  // price of their own: their impact is its plan's, not the leverage engine's quote's
  const safeSwap = safePlan && !safePlan.isLoading ? safePlan.plan?.swap : undefined;
  const safeSwapImpact =
    safeSwap && dolaMarketPrice !== undefined
      ? swapPriceImpact(safeUpParams ? "up" : "down", safeSwap.dola, safeSwap.collateral, swapRefPrice, dolaMarketPrice)
      : undefined;
  const shownUpPriceImpact = safeUpParams && safeSwapImpact ? safeSwapImpact : upPriceImpact;
  const shownDownPriceImpact = safeDownParams && safeSwapImpact ? safeSwapImpact : downPriceImpact;
  // and so are its rate and amounts: its rounds deposit, or repay with, each swap's
  // minimum, what they give over it staying in the Safe (its note says how much)
  const safeSwapMinOut =
    safeSwap && safePlan?.plan
      ? Number(formatUnits(safePlan.plan.minOut, safeUpParams ? (market.decimals ?? 18) : 18))
      : undefined;
  const shownQuote = safeUpParams && safeSwap ? safeSwap.dola / safeSwap.collateral : quote;
  const shownCollateralAdded = safeUpParams && safeSwap ? safeSwap.collateral : expectedCollateralAdded;
  const shownMinCollateralOut = safeUpParams && safeSwapMinOut !== undefined ? safeSwapMinOut : minCollateralOut;
  const shownDownDolaOut = safeDownParams && safeSwap ? safeSwap.dola : downDolaOut;
  const shownMinDolaOut = safeDownParams && safeSwapMinOut !== undefined ? safeSwapMinOut : minDolaOut;
  // the DOLA added from the wallet repays first: the sale repays what it leaves of the
  // debt, the rest of the sale going to the wallet
  const saleDebt = Math.max(0, position.debt - debtNum);
  const shownDebtReduced = Math.min(shownMinDolaOut, saleDebt);
  const shownAggregator = safeSwap ? aggregatorsName(safeSwap.aggregators) : upImpact?.bestProxyName;

  // pre-fill a deleverage that repays the whole debt: just enough collateral for
  // the sale's minimum out to cover it, with `coverDebtMargin` to spare
  async function fillCoverDebt() {
    if (!aleData) return;
    const req = ++coverDebtReq.current;
    setCoverDebt({ pending: true });
    const res = await getCollateralToCoverDebt(
      market,
      aleData,
      position.debt,
      position.depositsRaw,
      aleSlippage,
      dolaPrice,
    ).catch(() => ({ amount: "", covers: false, errorMsg: "Quote failed" }));
    if (req !== coverDebtReq.current) return;
    if (res.errorMsg) return setCoverDebt({ pending: false, error: res.errorMsg });

    setCol(res.amount);
    // the sale repays everything: no wallet DOLA needed on top
    setDebt("");
    setCoverDebt(
      res.covers
        ? { pending: false, coveredAt: res.amount }
        : { pending: false, shortfallAt: res.amount },
    );
  }

  // the "Cover full debt" control and its notes, shared by the form and the deleverage modal
  const coverDebtButton =
    position.debt > 0 && position.deposits > 0 ? (
      <button
        type="button"
        onClick={fillCoverDebt}
        disabled={coverDebt.pending}
        className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20 disabled:opacity-60"
        title={`Fill in just enough ${market.name} to sell to repay all your debt, with a ${coverDebtMarginText(market)} margin`}
      >
        {coverDebt.pending ? <Loader2 className="size-3 animate-spin" /> : <Calculator className="size-3" />}
        {coverDebt.pending ? "Calculating…" : "Cover full debt"}
      </button>
    ) : undefined;
  const coverDebtNotes = leverageDownActive && (
    <>
      {coverDebt.error && (
        <Msg tone="error">Couldn&apos;t size a sale that covers your debt: {coverDebt.error}</Msg>
      )}
      {/* only while the filled amount is untouched — once edited it's the user's call */}
      {coverDebt.shortfallAt === col && (
        <Msg tone="warn">
          Selling all your {market.name} wouldn&apos;t repay your whole debt at the current quote. Repay
          part of it from your wallet first (Repay tab), then close the rest here.
        </Msg>
      )}
    </>
  );

  // --- deleverage level -------------------------------------------------------
  // The slider works on the same leveraged level as leverage-up (deposits ÷
  // equity, DOLA counted at $1 as everywhere else). Selling collateral to repay
  // debt takes the same value off both sides, so equity holds and the level falls
  // with the deposits: selling x leaves (deposits − x) × price ÷ equity, and 1x is
  // debt-free. The level is read off the amount to sell, so the slider and the
  // typed amount can't disagree.
  const positionWorthUsd = position.deposits * (market.price || 0);
  const positionEquityUsd = positionWorthUsd - position.debt;
  const positionLevel = estimatedLeverage(positionWorthUsd, position.debt);
  const canSlideDeleverage = position.debt > 0 && positionLevel !== null && positionLevel > 1.005;
  // A sale that repays the whole debt leaves exactly 1x. Read off the oracle
  // price instead, an amount sized on a better-than-oracle quote would sit a
  // hair above it (1.01x), so say it outright: while the cover sizing runs (so a
  // slider dropped at 1x doesn't spring back meanwhile), for the amount it
  // filled (until edited), and whenever the quote shows the debt cleared.
  const clearsDebt =
    coverDebt.pending ||
    (!!coverDebt.coveredAt && col === coverDebt.coveredAt) ||
    (leverageDownActive && colNum > 0 && !!downImpact && !downLoading && minDolaOut >= saleDebt);
  const deleverageLevel =
    canSlideDeleverage && !clearsDebt
      ? Math.min(
          positionLevel!,
          Math.max(1, ((position.deposits - colNum) * market.price) / positionEquityUsd),
        )
      : 1;
  const setDeleverageFromSlider = (level: number) => {
    // the slider snaps to 0.01, so its top can sit a hair under the current level:
    // half a step of tolerance keeps that from selling anything
    if (level >= positionLevel! - 0.005) return setCol("");
    // debt-free is the one level the oracle price can't size: the sale has to
    // cover the debt at the real quote, so the floor runs the quoted sizing
    if (level <= 1.005) return void fillCoverDebt();
    const sell = position.deposits - (level * positionEquityUsd) / market.price;
    setCol(sell > 0 ? toAmountInput(sell, market.decimals ?? 18) : "");
  };

  // --- sell DBR while repaying ----------------------------------------------
  const dbrPriceData = useDbrPrice();
  const dbrPriceInDola = dbrPriceData?.priceDola ?? 0;
  const repayingNow = (mode === "repay" || mode === "r&w") && !leverageDownActive;
  const sellDbrAvailable = repayingNow && accountDbr.balance > 0;
  const sellDbrActive = sellDbrAvailable && sellDbr;
  const dbrSellNum = sellDbrActive ? parseFloat(dbrSellAmount) || 0 : 0;
  const estDolaFromDbr = dbrSellNum * dbrPriceInDola;
  const minDolaFromDbr = minDolaForDbrSale(dbrSellNum, dbrPriceInDola);

  // net APY at the chosen leverage level (supply APY compounded minus borrow
  // cost, net of any Merkl borrow rebate)
  const leverageApy = marketSupplyApy(market);
  const leverageNetApy = marketNetApy(market, dbrPriceInDola, leverageLevel);
  // the same figure with the Merkl rebate taken out, so a borrower can see what
  // the position earns once the campaign stops paying
  const leverageNetApyExclRewards = calculateNetApy(
    marketSupplyApy(market),
    market.collateralFactor,
    dbrPriceInDola,
    leverageLevel,
  );
  const hasBorrowRewards = activeMerklBorrowApr(market) > 0;

  // --- DBR auto-buy --------------------------------------------------------
  const effectiveBorrowNum = leverageUpActive ? effectiveLevDola : debtNum;
  const effectiveBorrowStr = leverageUpActive ? (effectiveLevDola > 0 ? effectiveLevDola.toFixed(18) : "") : debt;
  const borrowingNow = (isDebtBorrow(mode) || leverageUpActive) && effectiveBorrowNum > 0;
  const { approx, isLoading: isEstimating, isError: estimateFailed } = useDbrApprox(
    effectiveBorrowStr,
    durationDays,
    borrowingNow && autoBuyDbr,
  );
  const dbrCostNum = borrowingNow && autoBuyDbr ? (approx?.dolaForDbrWithSlippageNum ?? 0) : 0;
  // DBR added to the balance when auto-buying (for the runway preview)
  const safeDbr = useSafeDbrCost(!canSignPermits && borrowingNow && autoBuyDbr ? approx?.minDbr : undefined);
  const dbrBought = borrowingNow && autoBuyDbr ? ((safeDbr.aero ? approx?.minDbrNum : approx?.dbrNeededNum) ?? 0) : 0;

  // --- deltas for health preview -------------------------------------------
  const depositsDelta = leverageUpActive
    ? depositIsDola
      ? expectedCollateralAdded
      : initialCollateral + levColAdded
    : leverageDownActive
      ? -colNum
      : usesCollateral(mode)
        ? isCollateralDeposit(mode)
          ? depositingForOther
            ? 0
            : colNum
          : -colNum
        : 0;
  const debtDelta = leverageUpActive
    ? effectiveLevDola + dbrCostNum
    : leverageDownActive
      ? -(shownDebtReduced + debtNum)
      : usesDebt(mode)
        ? isDebtBorrow(mode)
          ? debtNum + dbrCostNum
          : -debtNum
        : 0;
  // where a deleverage actually lands, from the quoted sale rather than the slider
  const delevAfterLevel = leverageDownActive
    ? estimatedLeverage(
        Math.max(0, position.deposits + depositsDelta) * market.price,
        Math.max(0, position.debt + debtDelta),
      )
    : null;

  // --- max values -----------------------------------------------------------
  const maxBorrow = useMemo(
    () => calcMaxBorrow(market, position.deposits, position.debt, isCollateralDeposit(mode) ? colNum : 0),
    [market, position.deposits, position.debt, mode, colNum],
  );
  const maxWithdraw = useMemo(() => {
    if (leverageDownActive) return position.deposits; // debt is repaid in the same tx
    if (position.debt > 0) {
      const remainingDebt = (position.debt+debtDelta)
      const floor = remainingDebt / (market.collateralFactor * market.price);
      return remainingDebt > 0 ? Math.max(0, position.deposits - floor) * 0.999 : position.deposits;
    }
    return position.deposits;
  }, [position.deposits, position.debt, market.collateralFactor, market.price, leverageDownActive, debtDelta]);
  const maxRepay = Math.min(dolaBalance, position.debt);

  // What a deposit is paid in from the wallet: the collateral, native ETH, or a
  // leverage deposit's DOLA or underlying. `max` is what "Max" fills in.
  const walletToken =
    depositIsDola
      ? { symbol: "DOLA", balance: dolaBalance, max: dolaBalance, maxRaw: dolaRaw, decimals: 18, priceUsd: dolaPrice }
      : depositIsUnderlying && underlying
        ? {
            symbol: underlying.symbol,
            balance: underlying.balance,
            max: underlying.balance,
            // the raw balance means nothing until its decimals are read
            maxRaw: underlying.decimals === undefined ? 0n : underlying.balanceRaw,
            decimals: underlying.decimals ?? market.decimals ?? 18,
            priceUsd: underlying.exRate ? market.price / underlying.exRate : undefined,
          }
        : nativeActive
          ? {
              symbol: "ETH",
              balance: ethBalance,
              // native ETH keeps a gas buffer → number max
              max: Math.max(0, ethBalance - 0.01),
              maxRaw: toRaw18(Math.max(0, ethBalance - 0.01)),
              decimals: 18,
              priceUsd: market.price,
            }
          : {
              symbol: market.name,
              balance: position.collateralBalance,
              max: position.collateralBalance,
              maxRaw: position.collateralBalanceRaw,
              decimals: market.decimals ?? 18,
              priceUsd: market.price,
            };

  // exact on-chain "Max" amounts (bigint) so the value round-trips through parseUnits
  // without overshooting the real balance (which would revert the tx)
  const colDecimals = isCollateralDeposit(mode) ? walletToken.decimals : market.decimals ?? 18;

  const colMaxRaw = isCollateralDeposit(mode) ? walletToken.maxRaw : position.depositsRaw;

  const debtMaxRaw = isDebtBorrow(mode)
    ? toRaw18(maxBorrow) // borrow max is a derived limit, not a balance
    : dolaRaw < position.debtRaw
      ? dolaRaw
      : position.debtRaw;

  // --- validation -----------------------------------------------------------
  const error = useMemo(() => {
    const newDebt = Math.max(0, position.debt + debtDelta);
    if (leverageUpActive || leverageDownActive) {
      const impactErr = leverageUpActive ? upImpact?.errorMsg : downImpact?.errorMsg;
      if (impactErr) return impactErr;
    }
    // a PT's quote against Pendle's price, as txLeverageUp checks it again before
    // sending: refused upfront when there's no Pendle price, otherwise once quoted
    if (leverageUpActive && market.isPendle && effectiveLevDola > 0) {
      const quoted = !upPending && expectedCollateralAdded > 0;
      if (quoted || !swapReferencePrice(market)) {
        const dolaConverted = effectiveLevDola + (depositIsDola && aleData?.isTransformToDola ? colNum : 0);
        const ptError = ptLeverageQuoteError(market, dolaConverted, minCollateralOut, dolaPrice);
        if (ptError) return ptError;
      }
    }
    if (leverageUpActive && !canLeverageUp && colNum > 0)
      return "Not enough free borrowing power to leverage: repay debt or deposit more collateral.";
    if ((isDebtBorrow(mode) && debtNum > 0) || (leverageUpActive && effectiveLevDola > 0)) {
      if (market.isComingSoon) return "Borrowing opens once the proposal adding this market executes.";
      if (market.borrowPaused) return "Borrowing is paused for this market.";
      if (market.isPhasingOut) return "This market is phasing out: borrowing is disabled.";
      if (effectiveBorrowNum + dbrCostNum > market.leftToBorrow)
        return `Only ${shortenNumber(market.leftToBorrow, 2)} DOLA available to borrow right now${dbrCostNum > 0 ? " (incl. the auto-bought DBR cost)" : ""
          }.`;
      if (depositsDelta + position.deposits <= 0) return "Deposit collateral before borrowing.";
    }
    if (isCollateralDeposit(mode) && colNum > walletToken.balance + 1e-9)
      return `Not enough ${walletToken.symbol} in your wallet.`;
    // your own position doesn't change, so its limits don't apply; the recipient's
    // own feedback sits under its input, only a missing one is called out here
    if (depositingForOther)
      return recipient.status === "empty" && colNum > 0 ? "Enter the recipient's address or ENS name." : null;
    if (mode === "withdraw" || mode === "r&w") {
      if (colNum > maxWithdraw + 1e-9) {
        return leverageDownActive
          ? "Amount exceeds your deposited collateral."
          : "Withdrawal amount exceeds your safely withdrawable amount.";
      }
    }
    // when selling DBR, the sale proceeds count toward the repayment
    if ((mode === "repay" || mode === "r&w") && debtNum - (sellDbrActive ? minDolaFromDbr : 0) > dolaBalance + 1e-9)
      return "Not enough DOLA in your wallet to repay.";
    if ((mode === "repay" || mode === "r&w") && debtNum > position.debt + 1e-9)
      return "Repay amount exceeds your debt.";
    // the sale would have no debt left to repay
    if (leverageDownActive && colNum > 0 && debtNum > 0 && debtNum >= position.debt - 1e-9)
      return "The DOLA you add already repays the whole debt: repay without deleveraging.";
    if (sellDbrActive && dbrSellNum > accountDbr.balance + 1e-9)
      return "DBR amount to sell exceeds your balance.";
    if (newDebt > 0 && newDebt < market.minDebt)
      return `Resulting debt must be at least ${shortenNumber(market.minDebt, 0)} DOLA (or zero).`;
    const { newPerc } = calcNewHealth(market, position.deposits, position.debt, depositsDelta, debtDelta);
    if (100 - newPerc >= MAX_BORROWING_LIMIT_PERC)
      return "This would use up nearly all your borrowing power, leave a safety margin.";
    return null;
  }, [
    mode, colNum, debtNum, dbrCostNum, depositsDelta, debtDelta, position, market, dolaBalance,
    maxWithdraw, leverageUpActive, leverageDownActive, canLeverageUp, upImpact, downImpact, effectiveLevDola,
    effectiveBorrowNum, minCollateralOut, sellDbrActive, dbrSellNum, minDolaFromDbr,
    accountDbr.balance, walletToken.balance, walletToken.symbol, depositingForOther, recipient.status,
    upPending, expectedCollateralAdded, dolaPrice, depositIsDola, aleData,
  ]);

  const needsDbrWarning = borrowingNow && !autoBuyDbr && accountDbr.balance <= 0;
  const waitingForEstimate = borrowingNow && autoBuyDbr && (isEstimating || !approx);
  const waitingForLeverage =
    (leverageUpActive && hasLeverageBoost && (upPending || !upImpact)) ||
    (leverageDownActive && colNum > 0 && (downLoading || !downImpact)) ||
    (underlyingRateLoading && colNum > 0);

  const hasInput = leverageUpActive
    ? effectiveLevDola > 0 || colNum > 0
    : leverageDownActive
      ? colNum > 0
      : (usesCollateral(mode) && colNum > 0) || (usesDebt(mode) && debtNum > 0);
  const sellDbrIncomplete = sellDbrActive && dbrSellNum <= 0;
  // contracts can't borrow on FiRM unless whitelisted
  const blockedAleBorrow = !!ALE_V6 && hasCode && canSignPermits && (leverageUpActive || (nativeActive && colNum > 0) || autoBuyDbr);
  const blockedContractBorrow = borrowingNow && (isNotWhitelistedContract || blockedAleBorrow);
  const recipientMissing = onBehalfActive && recipient.status !== "ok";
  // a high price impact, one that can't be measured, or a high slippage on a stable
  // market: the swap goes only once confirmed (the checkbox by the button)
  const swapRisk = swapRisks({
    market,
    impact: leverageUpActive ? shownUpPriceImpact : leverageDownActive ? shownDownPriceImpact : undefined,
    quoted: leverageUpActive
      ? isValidLeverageUp && !upPending && expectedCollateralAdded > 0
      : leverageDownActive && colNum > 0 && !downLoading && !!downImpact && !downImpact.errorMsg,
    slippage: aleSlippage,
  });
  const swapConfirmation = useSwapRiskConfirmation(swapRisk);
  const canSubmit =
    isConnected && hasInput && !error && !needsDbrWarning && !isPending && !waitingForEstimate &&
    !waitingForLeverage && !sellDbrIncomplete && !blockedContractBorrow && !recipientMissing &&
    !waitingForSafePlan && !safePlan?.error && swapConfirmation.ok;

  // What the transaction leaves of the position: all its debt repaid, the collateral left in or not
  // ("repaid"), or nothing at all, all its collateral withdrawn too ("closed"). A deleverage repays the
  // debt its sale's minimum covers, what the DOLA added leaves of it (saleDebt)
  function exitOf(): ExitType | undefined {
    const hadDebt = position.debtRaw > 0n;
    const withdraws = leverageDownActive || (usesCollateral(mode) && !isCollateralDeposit(mode));
    const repays = leverageDownActive || (usesDebt(mode) && !isDebtBorrow(mode));
    const withdrawsAll =
      withdraws && position.depositsRaw > 0n && toUnits(col, market.decimals ?? 18) >= position.depositsRaw;
    const repaysAll =
      repays && hadDebt && (leverageDownActive ? shownMinDolaOut >= saleDebt : toUnits(debt, 18) >= position.debtRaw);
    if (withdrawsAll && (!hadDebt || repaysAll)) return "closed";
    return repaysAll ? "repaid" : undefined;
  }

  // Every transaction of the form: entering the market (a deposit, a borrow, a leverage up) takes the
  // wallet's proof of agreement first, as on inverse-web; leaving it doesn't
  const run = (label: string, action: () => Promise<Hash>) =>
    runTx(label, action, { needPoaFirst: isCollateralDeposit(mode) || isDebtBorrow(mode) });

  // once a transaction that leaves the market is confirmed, the borrower is asked why
  async function submit() {
    const exitType = exitOf();
    const account = address;
    const hash = await send();
    if (exitType && hash) askWhyBorrowerLeft({ market: market.address, account, exitType, txHash: hash });
  }

  function send() {
    const label = MODES.find((m) => m.key === mode)!.label;
    const withAutoBuy = borrowingNow && autoBuyDbr && durationDays > 0;
    if (leverageUpActive && safeLeverage) {
      return run("Leverage up", () =>
        txSafeLeverageUp({
          market,
          aleData: aleData!,
          initialDeposit: toUnits(col, colDecimalsForTx),
          depositIsDola,
          depositIsUnderlying,
          borrow: toUnits(effectiveLevDola.toFixed(18), 18),
          dbrDays: withAutoBuy ? durationDays : undefined,
          slippagePerc: aleSlippage,
          minDebt: market.minDebt,
          // what it's sized again to can't fall short of what the form shows
          shownMinOut: safeUp.isLoading ? undefined : safeUp.plan?.minOut,
        }),
      );
    }
    if (leverageDownActive && safeLeverage) {
      return run("Deleverage", () =>
        txSafeLeverageDown({
          market,
          aleData: aleData!,
          sell: toUnits(col, market.decimals ?? 18),
          extraDola: toUnits(debt, 18),
          slippagePerc: aleSlippage,
          shownMinOut: safeDown.isLoading ? undefined : safeDown.plan?.minOut,
        }),
      );
    }
    if (leverageUpActive) {
      return run("Leverage up", () =>
        txLeverageUp(
          market,
          aleData!,
          effectiveLevDola,
          col || "0",
          minCollateralOut,
          aleSlippage,
          withAutoBuy,
          durationDays,
          dolaPrice,
          inputAsset,
        ),
      );
    }
    if (leverageDownActive) {
      return run("Deleverage", () =>
        txLeverageDown(market, aleData!, col, minDolaOut, debt || "0", aleSlippage),
      );
    }
    // native ETH only matters when collateral actually moves
    const nativeCol = nativeActive && colNum > 0;
    switch (mode) {
      case "deposit":
        if (onBehalfActive) {
          if (recipient.status !== "ok") return;
          const to = recipient.address;
          return run(recipient.isSelf ? label : "Deposit on behalf", () => txDeposit(market, col, to));
        }
        return nativeCol
          ? run("Deposit ETH", () => txDepositNative(market, col))
          : run(label, () => txDeposit(market, col));
      case "withdraw":
        return nativeCol
          ? run("Withdraw ETH", () => txWithdrawNative(market, col))
          : run(label, () => txWithdraw(market, col));
      case "borrow":
        return withAutoBuy
          ? run("Borrow + buy DBR", () => txDepositAndBorrowWithDbr(market, "0", debt, durationDays))
          : run(label, () => txBorrow(market, debt));
      case "repay":
        return sellDbrActive
          ? run("Sell DBR & repay", () => txSellDbrAndRepay(market, debt, dbrSellAmount, minDolaFromDbr))
          : run(label, () => txRepay(market, debt));
      case "d&b":
        if (nativeCol) {
          if (debtNum <= 0) return run("Deposit ETH", () => txDepositNative(market, col));
          return withAutoBuy
            ? run("Deposit ETH, borrow & buy DBR", () =>
              txDepositNativeAndBorrowWithDbr(market, col, debt, durationDays),
            )
            : run("Deposit ETH & borrow", () => txDepositNativeAndBorrow(market, col, debt));
        }
        return withAutoBuy
          ? run("Deposit, borrow & buy DBR", () =>
            txDepositAndBorrowWithDbr(market, col || "0", debt, durationDays),
          )
          : run(label, () => txDepositAndBorrow(market, col || "0", debt || "0"));
      case "r&w":
        if (sellDbrActive) {
          return run("Sell DBR, repay & withdraw", () =>
            txSellDbrRepayAndWithdraw(market, debt || "0", col || "0", dbrSellAmount, minDolaFromDbr, nativeCol),
          );
        }
        return nativeCol
          ? run("Repay & withdraw ETH", () => txRepayAndWithdrawNative(market, debt || "0", col))
          : run(label, () => txRepayAndWithdraw(market, debt || "0", col || "0"));
    }
  }

  const isWaitingResults = waitingForLeverage || waitingForEstimate || upPending;

  // the approval the action takes, for a wallet that batches it with the action
  // (a Safe's rounds say so in their own note)
  const pendingApproval = useMemo((): { token: Address; spender: Address; amount: bigint; symbol: string } | null => {
    const collateral = market.collateral as Address;
    const dola = ADDRESSES.DOLA as Address;
    if (safeLeverage && (leverageUpActive || leverageDownActive)) return null;
    if (leverageUpActive) {
      // what the ALE pulls: the collateral, DOLA or the vault's underlying (txLeverageUp's deposit token)
      return colNum > 0
        ? {
            token: depositIsDola ? dola : depositIsUnderlying && aleData ? aleData.buySellToken : collateral,
            spender: ADDRESSES.f2ale,
            amount: toUnits(col, colDecimalsForTx),
            symbol: depositIsDola ? "DOLA" : depositIsUnderlying ? (market.underlyingSymbol ?? market.name) : market.name,
          }
        : null;
    }
    if (leverageDownActive) {
      return debtNum > 0 ? { token: dola, spender: ADDRESSES.f2ale, amount: toUnits(debt, 18), symbol: "DOLA" } : null;
    }
    if (isCollateralDeposit(mode) && colNum > 0 && !nativeActive) {
      // the helper pulls it for an EOA's DBR auto-buy, a Safe deposits it itself
      const viaHelper = borrowingNow && autoBuyDbr && canSignPermits;
      return {
        token: collateral,
        spender: viaHelper ? ADDRESSES.f2helper : (market.address as Address),
        amount: toUnits(col, market.decimals ?? 18),
        symbol: market.name,
      };
    }
    if ((mode === "repay" || mode === "r&w") && debtNum > 0 && !sellDbrActive) {
      // native ETH out goes through the helper, which pulls the DOLA
      const viaHelper = nativeActive && colNum > 0;
      return {
        token: dola,
        spender: viaHelper ? ADDRESSES.f2helper : (market.address as Address),
        amount: toUnits(debt, 18),
        symbol: "DOLA",
      };
    }
    return null;
  }, [
    market, safeLeverage, leverageUpActive, leverageDownActive, colNum, depositIsDola, depositIsUnderlying, aleData, col,
    colDecimalsForTx, debtNum, debt, mode, nativeActive, borrowingNow, autoBuyDbr, canSignPermits, sellDbrActive,
  ]);
  const allowance = useAllowance(pendingApproval?.token, pendingApproval?.spender);
  const needsApproval = !!pendingApproval && allowance !== undefined && allowance < pendingApproval.amount;

  const submitLabel = isPending
    ? waitingForSafe
      ? "Waiting for your Safe…"
      : "Confirming…"
    : waitingForLeverage && hasInput
      ? "Fetching quote…"
      : waitingForEstimate && hasInput
        ? "Estimating DBR cost…"
        : waitingForSafePlan && hasInput
          ? "Sizing the Safe's looping rounds…"
          : leverageUpActive
            ? "Leverage up"
            : leverageDownActive
              ? "Deleverage"
              : depositingForOther
                ? "Deposit on behalf"
                : MODES.find((m) => m.key === mode)!.label;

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

      {(mode === "d&b" || mode === "r&w") && leverageAvailable && !nativeActive && (() => {
        const isUp = mode === "d&b";
        const Icon = isUp ? TrendingUp : TrendingDown;
        const disabled = !!leverageAccountBlock || (isUp && !leverageUpAllowed);
        const hasMarketAleAllowanceIssue = isUp && ['marketwithissue'].includes(market.name)
        return (
          <div className={cn("rounded-xl border border-border/70 bg-muted/30 px-4 py-3", disabled && "opacity-50")}>
            <div className="flex items-center justify-between gap-2">
              <label className={cn("flex items-center gap-2", !disabled && "cursor-pointer")}
                onClick={() => {
                  if (hasMarketAleAllowanceIssue) {
                    alert("Sorry, this market cannot use the leverage engine at the moment due to a temporary allowance issue, borrowing and manual looping is still possible as well as de-leveraging.")
                  }
                }}
              >
                <input
                  type="checkbox"
                  checked={useLeverage}
                  disabled={disabled || hasMarketAleAllowanceIssue}
                  onChange={(e) => handleLeverageToggle(e.target.checked, isUp)}
                  className="size-4 accent-[var(--color-primary)]"
                />
                <span className="flex items-center gap-1.5 text-sm font-extrabold">
                  <Icon className="size-4 text-primary" />
                  {isUp ? "Leverage" : "Deleverage (sell collateral to repay debt)"}
                </span>
              </label>

              {useLeverage && !disabled && (
                <button
                  type="button"
                  onClick={() => (isUp ? setLevModalOpen(true) : setDelevModalOpen(true))}
                  className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <Settings2 className="size-3" />
                  Adjust
                </button>
              )}
            </div>

            {useLeverage && isUp && leverageUpActive && (
              <div className="mt-1.5 space-y-0.5 text-xs tabular-nums text-muted-foreground">
                {upPending ? (
                  <p>Fetching quote…</p>
                ) : (
                  <>
                    <p className="flex items-center justify-between">
                      <span>
                        <span className="font-bold text-primary">≈ {leverageLevel.toFixed(2)}x</span>
                        {" · Est. net equity APY "}
                        <span className={cn("font-bold", leverageNetApy >= 0 ? "text-success" : "text-destructive")}>
                          {leverageNetApy >= 0 ? "+" : ""}{leverageNetApy.toFixed(2)}%
                        </span>
                      </span>
                      <span>Max slippage <span className="font-bold text-foreground">{aleSlippage}%</span></span>
                    </p>
                    <p className="flex items-center justify-between">
                      <span>
                        {/* {colNum > 0 && <><span className="font-bold text-foreground">{formatNumber(colNum, 4)}</span> {depositIsDola ? "DOLA" : market.name} initial deposit · </>} */}
                        <span className="font-bold text-foreground">{formatNumber(effectiveLevDola, 2)}</span> new DOLA debt
                      </span>
                      {expectedCollateralAdded > 0 && (
                        <span>Quote <span className="font-bold text-foreground">{formatNumber(shownQuote, 4)}</span> DOLA/{market.underlying.symbol}</span>
                      )}
                    </p>
                    {shownUpPriceImpact && (
                      <p>
                        Price impact{" "}
                        <span className={cn("font-bold", priceImpactTone(shownUpPriceImpact))}>
                          {formatPriceImpactPerc(shownUpPriceImpact.perc)}
                        </span>{" "}
                        (≈ {formatPriceImpactUsd(shownUpPriceImpact.usd)})
                      </p>
                    )}
                  </>
                )}
              </div>
            )}

            {useLeverage && !isUp && leverageDownActive && colNum > 0 && (
              <div className="mt-1.5 text-xs tabular-nums text-muted-foreground">
                {downLoading ? (
                  <p>Fetching quote…</p>
                ) : (
                  <p className="flex items-center justify-between">
                    <span>
                      {/* where the sale actually lands, from the quote rather than the slider's estimate */}
                      <span className="font-bold text-primary">
                        {formatLeverage(positionLevel)} → {formatLeverage(delevAfterLevel)}
                      </span>
                      {" · "}
                      <span className="font-bold text-foreground">
                        {formatNumber(shownDebtReduced + debtNum, 2)}
                      </span>{" "}
                      DOLA repaid
                    </span>
                    <span>Max slippage <span className="font-bold text-foreground">{aleSlippage}%</span></span>
                  </p>
                )}
              </div>
            )}

            {disabled && (
              <p className="mt-1.5 text-xs text-muted-foreground">
                {leverageAccountBlock ??
                  (ptMatured
                    ? "This PT has matured: Pendle no longer sells it, so leverage can't buy any. Deleverage still works."
                    : noDolaToBorrow
                      ? "No DOLA left to borrow in this market"
                      : "Borrowing disabled")}
              </p>
            )}

            {/* the yields above, and the modal's, count DOLA at $1 */}
            {isUp && useLeverage && !disabled && dolaMarketPrice !== undefined && dolaMarketPrice < DOLA_DEPEG_NOTE_PRICE && (
              <div className="mt-2 flex items-start gap-1.5 text-xs text-warning">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                <p>
                  <span className="font-bold">Note:</span>{" "}
                  All net APY estimations and yields assume DOLA is priced at $1 at the time of entry and exit of the position.
                  <br />
                  Users should independently verify expected yields and costs.
                </p>
              </div>
            )}
          </div>
        );
      })()}

      {nativeAvailable && !useLeverage && usesCollateral(mode) && !onBehalfActive && (
        <div className="flex items-center gap-2 text-xs">
          <span className="text-muted-foreground">Asset:</span>
          {([true, false] as const).map((n) => (
            <button
              key={String(n)}
              type="button"
              onClick={() => {
                setUseNativeEth(n);
                setCol("");
              }}
              className={cn(
                "rounded-full border px-3 py-1 font-medium transition-colors",
                useNativeEth === n
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {n ? "ETH" : "WETH"}
            </button>
          ))}
        </div>
      )}

      {leverageUpActive && depositAssets.length > 1 && (
        <DepositAssetPicker
          assets={depositAssets}
          value={inputAsset}
          onChange={setDepositAsset}
          market={market}
          underlying={underlying}
        />
      )}

      <div className="space-y-4">
        {usesCollateral(mode) && (
          <AmountInput
            label={
              leverageUpActive
                ? <span className="font-bold text-foreground">Initial deposit (optional):</span>
                : leverageDownActive
                  ? <span className="inline-flex items-center gap-1.5">
                    <AssetIcon market={market} size={16} />
                    Withdraw & sell <span className="font-bold text-foreground">{market.name}</span>
                  </span>
                  : isCollateralDeposit(mode)
                    ? <span className="inline-flex items-center gap-1.5">
                      <AssetIcon market={market} size={16} />
                      Deposit <span className="font-bold text-foreground">{nativeActive ? "ETH" : market.name}</span>
                    </span>
                    : <span className="inline-flex items-center gap-1.5">
                      <AssetIcon market={market} size={16} />
                      Withdraw <span className="font-bold text-foreground">{nativeActive ? "ETH" : market.name}</span>
                    </span>
            }
            symbol={walletToken.symbol}
            value={col}
            onChange={setCol}
            max={isCollateralDeposit(mode) ? walletToken.max : position.deposits}
            maxRaw={colMaxRaw}
            decimals={colDecimals}
            balanceLabel={
              isCollateralDeposit(mode)
                ? `Wallet: ${shortenNumber(walletToken.balance, 4)}`
                : `Deposited: ${shortenNumber(position.deposits, 4)}`
            }
            unitPriceUsd={walletToken.priceUsd}
            labelAction={
              // zaps end in the collateral, so not next to another deposit asset; none
              // where the market opts out (noZap: Pendle's PTs, as in inverse-web)
              isCollateralDeposit(mode) && inputAsset === "collateral" && !market.noZap ? (
                <button
                  type="button"
                  onClick={() => setZapOpen(true)}
                  className="inline-flex items-center gap-0.5 rounded-full bg-primary/10 px-1.5 py-0.5 text-[11px] font-semibold text-primary transition-colors hover:bg-primary/20"
                  title={`Zap any token into ${market.name}`}
                >
                  <Zap className="size-3" /> Zap in
                </button>
              ) : leverageDownActive ? (
                coverDebtButton
              ) : undefined
            }
          />
        )}
        {usesDebt(mode) && !leverageUpActive && (
          <AmountInput
            label={
              leverageDownActive
                ? "Extra DOLA to repay from wallet (optional)"
                : isDebtBorrow(mode)
                  ? <span className="inline-flex items-center gap-1.5">
                    <DolaIcon size={16} />
                    Borrow <span className="font-bold text-foreground">DOLA</span>
                  </span>
                  : <span className="inline-flex items-center gap-1.5">
                    <DolaIcon size={16} />
                    Repay <span className="font-bold text-foreground">DOLA</span>
                  </span>
            }
            symbol="DOLA"
            value={debt}
            onChange={setDebt}
            max={isDebtBorrow(mode) ? maxBorrow : maxRepay}
            maxRaw={debtMaxRaw}
            decimals={18}
            balanceLabel={
              isDebtBorrow(mode)
                ? `Max: ${shortenNumber(maxBorrow, 2)}`
                : `Debt: ${shortenNumber(position.debt, 2)}`
            }
          />
        )}
      </div>

      {mode === "deposit" && (
        <DepositOnBehalf
          enabled={onBehalf}
          onToggle={setOnBehalf}
          input={recipientInput}
          onInput={setRecipientInput}
          recipient={recipient}
          isWethMarket={isWethMarket}
        />
      )}

      {coverDebtNotes}

      {/* contract / multisig borrowing on FiRM is gated by a whitelist — flag it right under the borrow input */}
      {(isDebtBorrow(mode) || leverageUpActive) && isNotWhitelistedContract && (
        <Msg tone="error">
          {delegatedTo ? (
            <DelegatedAccountNote delegate={delegatedTo} />
          ) : (
            <>
              This {isSafe ? "Safe" : isMultisig ? "multisig" : "smart-contract"} wallet isn&apos;t
              whitelisted to borrow on FiRM, so borrowing is disabled. Borrowing from contracts requires governance
              whitelisting, request it on the{" "}
              <a href="https://forum.inverse.finance" target="_blank" rel="noreferrer" className="font-medium underline">
                forum
              </a>
              . You can still deposit, repay and withdraw.
            </>
          )}
        </Msg>
      )}

      {borrowingNow && blockedAleBorrow && isWhitelisted && (
        <Msg tone="error">To borrow directly, turn off DBR auto-buy, native ETH and leverage.</Msg>
      )}

      {leverageDownActive && colNum > 0 && (
        <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
          <SlippageInput value={aleSlippage} onChange={setAleSlippage} hint={safeSwapRounds ? SAFE_ROUNDS_SLIPPAGE_HINT : undefined} />
          <div className="space-y-1 border-t border-border/60 pt-2">
            <ImpactRow
              label="DOLA from collateral sale"
              value={`≈ ${formatNumber(shownDownDolaOut, 2)} (min ${formatNumber(shownMinDolaOut, 2)})`}
              loading={downLoading}
            />
            <PriceImpactRow
              label="Price impact"
              impact={shownDownPriceImpact}
              loading={downLoading || dolaPriceLoading}
            />
            <ImpactRow
              label="Debt repaid"
              value={`≈ ${formatNumber(shownDebtReduced + debtNum, 2)} DOLA`}
              loading={downLoading}
            />
            {shownMinDolaOut > saleDebt && (
              <ImpactRow
                label="DOLA sent to your wallet"
                value={`≈ ${formatNumber(shownMinDolaOut - saleDebt, 2)} DOLA`}
              />
            )}
          </div>
        </div>
      )}

      <Dialog open={levModalOpen} onOpenChange={(open) => {
        if (!open && !hasLeverageBoost) {
          handleLeverageToggle(false, true);
        }
        setLevModalOpen(open);
      }}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingUp className="size-5 text-primary" /> Leverage Up settings
            </DialogTitle>
            <DialogDescription>
              Raise the leveraged level of your position and set the slippage tolerance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {depositAssets.length > 1 && (
              <DepositAssetPicker
                assets={depositAssets}
                value={inputAsset}
                onChange={setDepositAsset}
                market={market}
                underlying={underlying}
              />
            )}

            <AmountInput
              label={<span className="text-foreground font-bold">Initial deposit (optional):</span>}
              symbol={walletToken.symbol}
              value={col}
              onChange={setCol}
              max={walletToken.max}
              maxRaw={walletToken.maxRaw}
              decimals={colDecimals}
              balanceLabel={`Wallet: ${shortenNumber(walletToken.balance, 4)}`}
              unitPriceUsd={walletToken.priceUsd}
            />

            {canLeverageUp ? (
              <>
                <div className="space-y-1">
                  <TooltipProvider delayDuration={200}>
                    <span className="flex items-center gap-1 text-xs font-bold text-foreground">
                      Leverage level on equity:
                      <InfoTip
                        label="Leverage level on equity"
                        hint="The leverage level you are aiming for on your Equity (TVL - debt), the level on the slider is a pre-estimation, the summary at the bottom shows where it actually ends up after quoting for the specific amounts."
                      />
                    </span>
                  </TooltipProvider>
                  <LeverageSlider
                    level={leverageLevel}
                    min={currentLevel}
                    max={maxLevel}
                    onChange={setLeverageFromSlider}
                  />
                </div>
                <DolaBoostInput
                  levDola={levDola}
                  leverageLevel={leverageLevel}
                  currentLevel={currentLevel}
                  equityDola={equityDola}
                  maxLevel={maxLevel}
                  dolaOverride={dolaOverride}
                  autoRound={autoRoundDola}
                  onDolaOverride={setDolaOverride}
                  onAutoRoundChange={setAutoRoundDola}
                  onLeverageChange={setLeverageLevel}
                />
              </>
            ) : (
              <Msg tone="warn">
                {noDolaToBorrow
                  ? "This market has no DOLA left to borrow, so leverage isn't available right now."
                  : position.debt > 0
                    ? "Your current debt leaves no room to leverage. Repay some debt or deposit more collateral first."
                    : "Enter an initial deposit to leverage."}
              </Msg>
            )}
            <SlippageInput value={aleSlippage} onChange={setAleSlippage} hint={safeSwapRounds ? SAFE_ROUNDS_SLIPPAGE_HINT : undefined} />

            <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
              <ImpactRow
                label="Quote:"
                value={`${formatNumber(shownQuote, 4)} DOLA per ${market.underlying.symbol}`}
                loading={upPending}
              />
              <PriceImpactRow
                label="Price impact:"
                impact={shownUpPriceImpact}
                loading={upPending || dolaPriceLoading}
              />
              <ImpactRow
                label="DOLA borrowed for the boost:"
                value={`${formatNumber(effectiveLevDola, 2)}`}
                loading={upPending}
              />
              <ImpactRow
                label={`${market.underlying.symbol} acquired${depositIsDola ? " (incl. your DOLA deposit)" : ""}:`}
                value={`≈ ${formatNumber(shownCollateralAdded, collateralDigits)} (min ${formatNumber(shownMinCollateralOut, collateralDigits)})`}
                loading={upPending}
              />
              {depositIsUnderlying && colNum > 0 && (
                <ImpactRow
                  label={`Your ${walletToken.symbol} deposit, as ${market.underlying.symbol}:`}
                  value={`≈ ${formatNumber(initialCollateral, collateralDigits)}`}
                  loading={underlyingRateLoading}
                />
              )}
              {
                !!shownAggregator && <ImpactRow
                label={safeSwap ? "Aggregator:" : "Best aggregator found:"}
                value={shownAggregator}
                loading={upPending}
              />
              }
              {
                leverageNetApy > 0 && <div className="border-t border-border/60 pt-2">
                  <div className="flex items-center justify-between text-sm">
                    <TooltipProvider delayDuration={200}>
                      <span className="flex items-center gap-1 font-medium">
                        Net equity APY at {leverageLevel.toFixed(2)}x
                        <InfoTip
                          label="Net equity APY"
                          hint="What the position earns at this leverage, annualised over your equity: the collateral's yield minus the DBR borrowing cost, plus any Merkl borrow rewards. Counts DOLA at $1: below $1, each DOLA borrowed buys less collateral, so it comes out lower."
                        />
                      </span>
                    </TooltipProvider>
                    <span
                      className={cn(
                        "font-semibold tabular-nums",
                        leverageNetApy >= 0 ? "text-success" : "text-destructive",
                      )}
                    >
                      {leverageNetApy >= 0 ? "+" : ""}
                      {leverageNetApy.toFixed(2)}%
                    </span>
                  </div>
                  {/* only worth a line while a campaign is running — without one
                      the two figures are the same number twice */}
                  {hasBorrowRewards && (
                    <div className="mt-1 flex items-center justify-between text-xs text-muted-foreground">
                      <span>Net equity APY excl. borrow rewards</span>
                      <span className="tabular-nums">
                        {leverageNetApyExclRewards >= 0 ? "+" : ""}
                        {leverageNetApyExclRewards.toFixed(2)}%
                      </span>
                    </div>
                  )}
                </div>
              }
            </div>
            <PriceImpactWarning impact={shownUpPriceImpact} />
            {safePlanNote}
          </div>

          <div className="border-t border-border/60 pt-4">
            <PositionSummary
              isLoading={isWaitingResults}
              market={market}
              position={position}
              depositsDelta={depositsDelta}
              debtDelta={debtDelta}
              accountDbr={accountDbr}
              dbrBalanceDelta={dbrBought}
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                handleLeverageToggle(false, true);
                setLevModalOpen(false);
              }}
            >
              Cancel leverage
            </Button>
            <Button size="sm" disabled={waitingForSafePlan} onClick={() => {
              if (!hasLeverageBoost) {
                handleLeverageToggle(false, true);
              }
              setLevModalOpen(false);
            }}>
              OK
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={delevModalOpen} onOpenChange={(open) => {
        // closed without an amount, there's nothing to deleverage
        if (!open && colNum <= 0) handleLeverageToggle(false, false);
        setDelevModalOpen(open);
      }}>
        <DialogContent
          className="max-w-xl max-h-[90vh] overflow-y-auto"
          // the first focusable is the level's ⓘ, and focus would pop its tooltip open
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <TrendingDown className="size-5 text-primary" /> Deleverage settings
            </DialogTitle>
            <DialogDescription>
              <b>Lower</b> the leveraged level of your position by selling collateral to repay debt, and set the
              slippage tolerance.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {canSlideDeleverage ? (
              <div className="space-y-1">
                <TooltipProvider delayDuration={200}>
                  <span className="flex items-center gap-1 text-xs font-bold text-foreground">
                    Leverage level on equity:
                    <InfoTip
                      label="Leverage level on equity"
                      hint="The level you are bringing your position down to, on your Equity (TVL - debt). 1x is debt-free: at that end the sale is sized on real quotes so the whole debt is repaid. Other levels are a pre-estimation, the summary at the bottom shows where it actually ends up after quoting."
                    />
                  </span>
                </TooltipProvider>
                <LeverageSlider
                  level={deleverageLevel}
                  min={1}
                  max={positionLevel!}
                  onChange={setDeleverageFromSlider}
                />
              </div>
            ) : (
              <Msg tone="info">
                {position.debt <= 0
                  ? "There's no debt to repay, so selling collateral here just sends its DOLA to your wallet."
                  : "There's no leverage left to slide down, use Cover full debt to repay what remains."}
              </Msg>
            )}

            <AmountInput
              label={<span className="font-bold text-foreground">Collateral sold:</span>}
              symbol={market.name}
              value={col}
              onChange={setCol}
              max={position.deposits}
              maxRaw={position.depositsRaw}
              decimals={market.decimals ?? 18}
              balanceLabel={`Deposited: ${shortenNumber(position.deposits, 4)}`}
              unitPriceUsd={market.price}
              labelAction={coverDebtButton}
            />
            {coverDebtNotes}

            <SlippageInput value={aleSlippage} onChange={setAleSlippage} hint={safeSwapRounds ? SAFE_ROUNDS_SLIPPAGE_HINT : undefined} />

            {colNum > 0 && (
              <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
                <ImpactRow
                  label="Quote:"
                  value={`${formatNumber(shownDownDolaOut / colNum, 4)} DOLA per ${market.underlying.symbol}`}
                  loading={downLoading}
                />
                <PriceImpactRow
                  label="Price impact:"
                  impact={shownDownPriceImpact}
                  loading={downLoading || dolaPriceLoading}
                />
                <ImpactRow
                  label="DOLA from collateral sale:"
                  value={`≈ ${formatNumber(shownDownDolaOut, 2)} (min ${formatNumber(shownMinDolaOut, 2)})`}
                  loading={downLoading}
                />
                <ImpactRow
                  label="Debt repaid:"
                  value={`≈ ${formatNumber(shownDebtReduced + debtNum, 2)} DOLA`}
                  loading={downLoading}
                />
                {shownMinDolaOut > saleDebt && (
                  <ImpactRow
                    label="DOLA sent to your wallet:"
                    value={`≈ ${formatNumber(shownMinDolaOut - saleDebt, 2)} DOLA`}
                    loading={downLoading}
                  />
                )}
              </div>
            )}

            <PriceImpactWarning impact={shownDownPriceImpact} />
            {/* e.g. a level that leaves less than the minimum debt — worth knowing before OK */}
            {colNum > 0 && error && <Msg tone="error">{error}</Msg>}
            {safePlanNote}
          </div>

          <div className="border-t border-border/60 pt-4">
            <PositionSummary
              isLoading={isWaitingResults}
              market={market}
              position={position}
              depositsDelta={depositsDelta}
              debtDelta={debtDelta}
              accountDbr={accountDbr}
            />
          </div>

          <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setCol("");
                handleLeverageToggle(false, false);
                setDelevModalOpen(false);
              }}
            >
              Cancel deleverage
            </Button>
            <Button size="sm" disabled={waitingForSafePlan} onClick={() => {
              if (colNum <= 0) handleLeverageToggle(false, false);
              setDelevModalOpen(false);
            }}>
              OK
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* {sellDbrAvailable && (
        <div className="space-y-3 rounded-xl border border-border/70 bg-muted/30 p-4">
          <label className="flex cursor-pointer items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-sm font-medium">
              <Zap className="size-4 text-primary" />
              Sell DBR towards the repayment
            </span>
            <input
              type="checkbox"
              checked={sellDbr}
              onChange={(e) => setSellDbr(e.target.checked)}
              className="size-4 accent-[var(--color-primary)]"
            />
          </label>
          {sellDbrActive && (
            <>
              <AmountInput
                label="DBR to sell"
                symbol="DBR"
                value={dbrSellAmount}
                onChange={setDbrSellAmount}
                max={accountDbr.balance}
                maxRaw={accountDbr.balanceRaw > 0n ? accountDbr.balanceRaw : undefined}
                decimals={18}
                balanceLabel={`Balance: ${shortenNumber(accountDbr.balance, 2)}`}
              />
              <div className="space-y-1 text-xs text-muted-foreground">
                <div className="flex justify-between">
                  <span>Estimated DOLA from sale</span>
                  <span className="tabular-nums">
                    ≈ {shortenNumber(estDolaFromDbr, 2)} (min {shortenNumber(minDolaFromDbr, 2)})
                  </span>
                </div>
                <p className="italic">
                  The sale proceeds count towards the repayment — the rest is pulled from your
                  wallet. Selling DBR reduces your fixed-rate runway.
                </p>
              </div>
            </>
          )}
        </div>
      )} */}

      {(isDebtBorrow(mode) || leverageUpActive) && (
        <DbrAutoBuySection
          enabled={autoBuyDbr}
          onToggle={setAutoBuyChoice}
          durationDays={durationDays}
          onDuration={setDurationDays}
          dbrNeeded={dbrBought}
          safeDbr={safeDbr}
          dbrCost={approx?.dolaForDbrWithSlippageNum ?? 0}
          isEstimating={isEstimating}
          hasDbr={hasDbr}
          signsPermit={canSignPermits}
        />
      )}

      {!borrowingNow && hasCode && isMultisig && isWhitelisted && (
        <Msg tone="info">
          {isSafe ? "Safe" : "Multisig"} detected and whitelisted to borrow on FiRM.
        </Msg>
      )}

      {safePlanNote}
      {error && <Msg tone="error">{error}</Msg>}
      {/* the leverage settings may be closed, the swap's cost still shows by the button */}
      {!error && <PriceImpactWarning impact={shownUpPriceImpact ?? shownDownPriceImpact} />}
      {!error && <SwapRiskConfirmation risks={swapRisk} confirmation={swapConfirmation} />}
      {!error && borrowingNow && autoBuyDbr && estimateFailed && (
        <Msg tone="warn">Could not estimate the DBR cost.</Msg>
      )}
      {/* {!error && needsDbrWarning && (
        <Msg tone="warn">
          You need DBR to borrow at a fixed rate. Enable auto-buy above, or acquire DBR first.
        </Msg>
      )} */}
      {/* {!error && borrowingNow && autoBuyDbr && dbrCostNum > 0 && (
        <Msg tone="info">
          The {shortenNumber(dbrCostNum, 2)} DOLA cost of the auto-bought DBR is added to your debt.
        </Msg>
      )} */}

      <PositionSummary
        isLoading={isWaitingResults}
        market={market}
        position={position}
        depositsDelta={depositsDelta}
        debtDelta={debtDelta}
        accountDbr={accountDbr}
        dbrBalanceDelta={dbrBought}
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
          {(isPending || ((waitingForLeverage || waitingForEstimate || waitingForSafePlan) && hasInput)) && (
            <Loader2 className="size-4 animate-spin" />
          )}
          {submitLabel}
        </Button>
      )}
      {isConnected && canBatch && needsApproval && pendingApproval && !isPending && (
        <BatchedApprovalNote symbol={pendingApproval.symbol} />
      )}

      {market.govLink && market.isGovTokenCollateral && (
        <p className="text-center text-xs text-muted-foreground">
          {market.name} keeps its governance rights while deposited.{" "}
          <Link href={market.govLink} className="text-primary hover:underline">
            Learn more
          </Link>
        </p>
      )}

      <ZapInModal market={market} open={zapOpen} onOpenChange={setZapOpen} onDone={onDone} />
    </div>
  );
}
