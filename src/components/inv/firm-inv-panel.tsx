"use client";

// Deposit / withdraw INV in the FiRM INV market, plus the DBR claim. Deliberately
// no borrow / repay / leverage — this market is used purely as a staking venue
// that keeps voting rights, so the loan side would only be noise here.
import { useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits, parseUnits } from "viem";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAccountPosition } from "@/hooks/use-account-position";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { txDeposit, txWithdraw } from "@/lib/firm-tx";
import { askWhyBorrowerLeft } from "@/lib/feedback-client";
import { RewardsCard } from "@/components/markets/rewards-card";
import { GovCard } from "@/components/markets/gov-card";
import { usePrices } from "@/hooks/use-rewards";
import type { FirmMarket } from "@/types/firm";
import { cn } from "@/lib/utils";
import { formatDollar, shortenNumber, formatNumber } from "@/lib/format";

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function FirmInvPanel({ market, dbrApr }: { market?: FirmMarket; dbrApr: number }) {
  const { address, isConnected } = useAccount();
  const [tab, setTab] = useState<"deposit" | "withdraw">("deposit");
  const [amount, setAmount] = useState("");
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;

  const { position, isLoading, refetch } = useAccountPosition(market);
  const { run, isPending } = useFirmAction(() => {
    setAmount("");
    refetch();
  }, { market });

  if (!market) return <Skeleton className="h-64 w-full rounded-xl" />;

  const depositing = tab === "deposit";
  const max = depositing ? position.collateralBalance : position.deposits;
  const amountNum = parseFloat(amount) || 0;
  const insufficient = amountNum > max + 1e-12;
  const canSubmit = isConnected && amountNum > 0 && !insufficient;

  // deposited INV keeps earning DBR; show what that's worth per month
  const monthlyDbrUsd = (position.deposits * invPrice * dbrApr) / 100 / 12;

  // the whole deposit, as "Max" fills it in
  const withdrawsAll = (value: string) => {
    try {
      return position.depositsRaw > 0n && parseUnits(value || "0", market.decimals ?? 18) >= position.depositsRaw;
    } catch {
      return false;
    }
  };

  const setMax = () =>
    setAmount(
      depositing
        ? formatUnits(position.collateralBalanceRaw, market.decimals ?? 18)
        : formatUnits(position.depositsRaw, market.decimals ?? 18),
    );

  return (
    <div className="space-y-4">
      {/* the user's position */}
      {isLoading ? (
        <Skeleton className="h-16 w-full rounded-lg" />
      ) : (
        position.deposits > 0 && (
          <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
            <Row
              label="Your staked INV on FiRM  "
              value={
                <>
                  {formatNumber(position.deposits, 2)}
                  {invPrice > 0 && (
                    <span className="ml-1.5 text-muted-foreground">
                      ({formatDollar(position.deposits * invPrice, 2)})
                    </span>
                  )}
                </>
              }
            />
            {dbrApr > 0 && (
              <Row
                label="DBR earned"
                value={<span className="text-success">≈ {formatDollar(monthlyDbrUsd, 2)}/month</span>}
              />
            )}
          </div>
        )
      )}

      {/* tabs */}
      <div className="grid grid-cols-2 rounded-full border border-border/60 bg-muted/40 p-0.5 text-sm">
        {(["deposit", "withdraw"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setAmount("");
            }}
            className={cn(
              "rounded-full py-1.5 font-medium capitalize transition-colors",
              tab === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/40 p-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{depositing ? "You deposit" : "You withdraw"}</span>
          <button onClick={setMax} className="hover:text-foreground">
            {depositing ? "Balance" : "Staked"}: {formatNumber(max, 2)} INV
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            placeholder="0.0"
            value={amount}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "" || /^\d*\.?\d*$/.test(v)) setAmount(v);
            }}
            className="h-11 border-0 bg-transparent px-0 text-2xl font-semibold tabular-nums shadow-none focus-visible:ring-0"
          />
          <span className="shrink-0 rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold">INV</span>
        </div>
        {amountNum > 0 && invPrice > 0 && (
          <div className="text-xs tabular-nums text-muted-foreground">
            ≈ {formatDollar(amountNum * invPrice, 2)}
          </div>
        )}
      </div>

      {!isConnected ? (
        <ConnectButton.Custom>
          {({ openConnectModal }) => (
            <Button className="w-full" size="lg" onClick={openConnectModal}>
              Connect wallet
            </Button>
          )}
        </ConnectButton.Custom>
      ) : (
        <Button
          className="w-full"
          size="lg"
          disabled={!canSubmit || isPending}
          onClick={async () => {
            // all of it withdrawn, no debt: once it's confirmed, the borrower is asked why they left
            const closes = !depositing && withdrawsAll(amount) && position.debtRaw === 0n;
            const hash = await run(
              depositing ? "Deposit INV" : "Withdraw INV",
              () => (depositing ? txDeposit(market, amount) : txWithdraw(market, amount)),
              { needPoaFirst: depositing },
            );
            if (closes && hash) askWhyBorrowerLeft({ market: market.address, account: address, exitType: "closed", txHash: hash });
          }}
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> {depositing ? "Depositing…" : "Withdrawing…"}
            </>
          ) : insufficient ? (
            depositing ? "Insufficient INV" : "Not enough staked"
          ) : amountNum <= 0 ? (
            "Enter an amount"
          ) : depositing ? (
            "Deposit INV"
          ) : (
            "Withdraw INV"
          )}
        </Button>
      )}

      {/* claimable DBR + the claim button, same card the market page uses */}
      <RewardsCard market={market} escrow={position.escrow} title="Claimable DBR" />

      {/* staked INV keeps its voting power — delegate it without leaving this page */}
      <GovCard market={market} escrow={position.escrow} />
    </div>
  );
}
