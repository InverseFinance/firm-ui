"use client";

// Stake / unstake INV against the sINV ERC4626 vault, with the connected
// wallet's position and what it earns per month in INV terms.
import { useState } from "react";
import { useAccount } from "wagmi";
import { formatUnits } from "viem";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useInvStaking, useSInvPosition } from "@/hooks/use-inv-staking";
import { useTokenBalance, useTokenBalanceRaw } from "@/hooks/use-token-balance";
import { txStakeInv, txUnstakeInv } from "@/lib/firm-sinv";
import { usePrices } from "@/hooks/use-rewards";
import { ADDRESSES } from "@/config/addresses";
import { cn } from "@/lib/utils";
import { formatDollar, formatNumber } from "@/lib/format";
import type { Address } from "viem";

const INV = ADDRESSES.INV as Address;

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

export function SInvPanel() {
  const { isConnected } = useAccount();
  const [tab, setTab] = useState<"stake" | "unstake">("stake");
  const [amount, setAmount] = useState("");
  const [isMax, setIsMax] = useState(false);

  const stats = useInvStaking();
  const pos = useSInvPosition();
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;

  const invBalance = useTokenBalance(INV, 18);
  const invBalanceRaw = useTokenBalanceRaw(INV);

  const { run, isPending } = useFirmAction(() => {
    setAmount("");
    setIsMax(false);
    pos.refetch();
  });

  const staking = tab === "stake";
  const max = staking ? invBalance : pos.invValue;
  const amountNum = parseFloat(amount) || 0;
  const insufficient = amountNum > max + 1e-12;
  const canSubmit = isConnected && amountNum > 0 && !insufficient;

  // what the staked INV compounds at the current rate
  const monthlyInvYield = (pos.invValue * stats.apy) / 100 / 12;
  // sINV shares minted for the entered INV (exRate is INV per sINV)
  const sharesOut = pos.exRate > 0 ? amountNum / pos.exRate : 0;

  const setMaxAmount = () => {
    if (staking) {
      setAmount(formatUnits(invBalanceRaw, 18));
      setIsMax(false);
    } else {
      setAmount(pos.invValue > 0 ? pos.invValue.toFixed(6) : "");
      setIsMax(true);
    }
  };

  return (
    <div className="space-y-4">
      {pos.shares > 0 && (
        <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
          <Row
            label="Your staked sINV"
            value={`${formatNumber(pos.shares, 2)} (${formatNumber(pos.invValue, 2)} INV)`}
          />
          <Row
            label="Current yield"
            value={
              <span className="text-success">≈ {formatNumber(monthlyInvYield, 2)} INV/month</span>
            }
          />
        </div>
      )}

      <div className="grid grid-cols-2 rounded-full border border-border/60 bg-muted/40 p-0.5 text-sm">
        {(["stake", "unstake"] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setAmount("");
              setIsMax(false);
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
          <span>{staking ? "You stake" : "You unstake"}</span>
          <button onClick={setMaxAmount} className="hover:text-foreground">
            {staking ? "Balance" : "Staked"}: {formatNumber(max, 2)} INV
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            placeholder="0.0"
            value={amount}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "" || /^\d*\.?\d*$/.test(v)) {
                setAmount(v);
                setIsMax(false);
              }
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

      {amountNum > 0 && (
        <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
          <Row
            label={staking ? "You receive (est.)" : "You receive"}
            value={
              staking
                ? `≈ ${formatNumber(sharesOut, 2)} sINV`
                : `≈ ${formatNumber(amountNum, 2)} INV`
            }
          />
        </div>
      )}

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
          onClick={() =>
            run(
              staking ? "Stake INV into sINV" : "Unstake sINV",
              () => (staking ? txStakeInv(amount) : txUnstakeInv(amount, isMax, pos.sharesRaw)),
              // to stake only: unstaking is an exit, which stays open without the agreement
              { needPoaFirst: staking },
            )
          }
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> {staking ? "Staking…" : "Unstaking…"}
            </>
          ) : insufficient ? (
            staking ? "Insufficient INV" : "Not enough staked"
          ) : amountNum <= 0 ? (
            "Enter an amount"
          ) : staking ? (
            "Stake INV"
          ) : (
            "Unstake to INV"
          )}
        </Button>
      )}
    </div>
  );
}
