"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowDown, ChevronDown, Loader2 } from "lucide-react";
import { formatUnits, type Address } from "viem";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useEnsoSwapQuote, useBuyTokenBalances } from "@/hooks/use-enso";
import { useTokenBalance, useTokenBalanceRaw, useNativeBalance } from "@/hooks/use-token-balance";
import { usePrices } from "@/hooks/use-rewards";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { BUY_TOKENS, DEFAULT_DBR_SLIPPAGE_BPS, executeEnsoSwap, type BuyToken } from "@/lib/enso";
import { ADDRESSES } from "@/config/addresses";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

const SLIPPAGE_PRESETS = [50, 100, 200]; // bps
const INV_ADDRESS = ADDRESSES.INV as Address;
const INV_LOGO = "https://www.inverse.finance/assets/inv-square-dark.jpeg";

function TokenLogo({ src, alt, size = 20 }: { src: string; alt: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      className="shrink-0 rounded-full bg-secondary object-contain ring-1 ring-border/60"
      style={{ width: size, height: size }}
    />
  );
}

function TokenSelect({
  token,
  tokens,
  onSelect,
}: {
  token: BuyToken;
  tokens: BuyToken[];
  onSelect: (t: BuyToken) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const balances = useBuyTokenBalances();
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center gap-1.5 rounded-full bg-secondary pl-1.5 pr-3 text-sm font-semibold text-secondary-foreground hover:bg-secondary/70"
      >
        <TokenLogo src={token.logo} alt={token.symbol} size={22} />
        {token.symbol}
        <ChevronDown className="size-4 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-60 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          {tokens.map((t) => {
            const bal = balances[t.symbol];
            return (
              <button
                key={t.symbol}
                type="button"
                onClick={() => {
                  onSelect(t);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-2 text-sm hover:bg-accent",
                  t.symbol === token.symbol && "bg-accent/50 font-semibold",
                )}
              >
                <TokenLogo src={t.logo} alt={t.symbol} size={20} />
                {t.symbol}
                {bal && bal.balance > 0 && (
                  <span className="ml-auto text-right leading-tight">
                    <span className="block tabular-nums">{shortenNumber(bal.balance, bal.balance < 1 ? 4 : 2)}</span>
                    {bal.usd > 0 && (
                      <span className="block text-[11px] font-normal text-muted-foreground tabular-nums">
                        {formatDollar(bal.usd, 2)}
                      </span>
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/** Buy INV with any supported token, routed via Enso into the connected wallet. */
export function BuyInvModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { isConnected } = useAccount();
  const queryClient = useQueryClient();
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;

  // exclude INV itself from the input list (no point buying INV with INV)
  const tokens = useMemo(
    () => BUY_TOKENS.filter((t) => t.address.toLowerCase() !== INV_ADDRESS.toLowerCase()),
    [],
  );

  const [token, setToken] = useState<BuyToken>(tokens[0]);
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(DEFAULT_DBR_SLIPPAGE_BPS);

  const nativeBal = useNativeBalance();
  const erc20Bal = useTokenBalance(token.isNative ? undefined : token.address, token.decimals);
  const erc20Raw = useTokenBalanceRaw(token.isNative ? undefined : token.address);
  const balance = token.isNative ? nativeBal : erc20Bal;

  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebounced(amount), 350);
    return () => clearTimeout(id);
  }, [amount]);

  const { quote, isLoading, isError } = useEnsoSwapQuote(
    token,
    debounced,
    INV_ADDRESS,
    18,
    slippageBps,
    open,
  );
  const amountNum = parseFloat(amount) || 0;
  const quoting = isLoading || (amountNum > 0 && debounced !== amount);

  const minReceived = useMemo(
    () => (quote ? quote.amountOut * (1 - slippageBps / 10_000) : 0),
    [quote, slippageBps],
  );

  const { run, isPending } = useFirmAction(() => {
    queryClient.invalidateQueries({ queryKey: ["enso"] });
    setAmount("");
    setDebounced("");
  });

  const insufficient = amountNum > balance;
  const canBuy = isConnected && amountNum > 0 && !insufficient && !!quote && !quoting;

  function setMax() {
    if (balance <= 0) return;
    // native: leave a little ETH for gas. ERC20: exact on-chain amount (no overshoot).
    setAmount(token.isNative ? String(Math.max(0, balance - 0.01)) : formatUnits(erc20Raw, token.decimals));
  }

  const impactTone =
    quote?.priceImpactPerc == null
      ? "text-muted-foreground"
      : quote.priceImpactPerc > 3
        ? "text-destructive"
        : quote.priceImpactPerc > 1
          ? "text-amber-500"
          : "text-muted-foreground";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TokenLogo src={INV_LOGO} alt="INV" size={28} />
            Buy INV
          </DialogTitle>
          <DialogDescription>
            Acquire INV with any token via Enso routing — it lands directly in your wallet.
          </DialogDescription>
        </DialogHeader>

        {/* pay */}
        <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/40 p-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>You pay</span>
            <button onClick={setMax} className="hover:text-foreground">
              Balance: {shortenNumber(balance, 4)} {token.symbol}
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
            <TokenSelect token={token} tokens={tokens} onSelect={setToken} />
          </div>
        </div>

        <div className="flex justify-center">
          <div className="rounded-full border border-border bg-card p-1.5">
            <ArrowDown className="size-4 text-muted-foreground" />
          </div>
        </div>

        {/* receive */}
        <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/40 p-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>You receive (estimated)</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2 text-2xl font-semibold tabular-nums">
              {quoting ? (
                <Loader2 className="size-5 animate-spin text-muted-foreground" />
              ) : quote ? (
                shortenNumber(quote.amountOut, 4)
              ) : (
                "0.0"
              )}
            </span>
            <span className="flex items-center gap-1.5 rounded-full bg-primary/15 py-1.5 pl-1.5 pr-3 text-sm font-semibold text-primary">
              <TokenLogo src={INV_LOGO} alt="INV" size={22} />
              INV
            </span>
          </div>
          {quote && invPrice > 0 && (
            <div className="text-xs text-muted-foreground tabular-nums">
              ≈ {formatDollar(quote.amountOut * invPrice, 2)}
            </div>
          )}
        </div>

        {/* slippage */}
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium text-muted-foreground">Max slippage</span>
          <div className="flex gap-1.5">
            {SLIPPAGE_PRESETS.map((bps) => (
              <button
                key={bps}
                onClick={() => setSlippageBps(bps)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  slippageBps === bps
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground",
                )}
              >
                {bps / 100}%
              </button>
            ))}
          </div>
        </div>

        {/* details */}
        {quote && !quoting && (
          <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-xs">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Rate</span>
              <span className="tabular-nums">
                1 {token.symbol} ≈ {shortenNumber(quote.rate, 4)} INV
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Price impact</span>
              <span className={cn("tabular-nums", impactTone)}>
                {quote.priceImpactPerc == null ? "—" : formatPercent(quote.priceImpactPerc)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Min. received</span>
              <span className="tabular-nums">{shortenNumber(minReceived, 4)} INV</span>
            </div>
          </div>
        )}

        {isError && amountNum > 0 && (
          <p className="text-center text-xs text-destructive">
            No route found for this amount. Try a different amount or token.
          </p>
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
            disabled={!canBuy || isPending}
            onClick={() => run(`Buy INV with ${token.symbol}`, () => executeEnsoSwap(token, amount, INV_ADDRESS, slippageBps))}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Buying INV…
              </>
            ) : insufficient ? (
              `Insufficient ${token.symbol}`
            ) : amountNum <= 0 ? (
              "Enter an amount"
            ) : (
              "Buy INV"
            )}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
