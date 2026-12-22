"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { formatUnits } from "viem";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowDown, ChevronDown, Loader2, Zap } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useDbrQuote, useBuyTokenBalances } from "@/hooks/use-enso";
import { useDbrPrice, useDolaPrice } from "@/hooks/use-markets";
import { usePrices } from "@/hooks/use-rewards";
import { useTokenBalance, useTokenBalanceRaw, useNativeBalance } from "@/hooks/use-token-balance";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { BUY_TOKENS, DBR_LOGO, executeDbrPurchase, type BuyToken } from "@/lib/enso";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

// DBR-specific: the DBR/DOLA pool is deep enough for a tight default. The shared
// DEFAULT_DBR_SLIPPAGE_BPS still covers the collateral zaps, which need more room.
const DEFAULT_SLIPPAGE_BPS = 25;
const SLIPPAGE_PRESETS = [25, 50, 100]; // bps
const MAX_SLIPPAGE_BPS = 5000; // 50%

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

function TokenSelect({ token, onSelect }: { token: BuyToken; onSelect: (t: BuyToken) => void }) {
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
          {BUY_TOKENS.map((t) => {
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

/** Classic trade UI: spend any supported token to acquire DBR, routed via Enso. */
export function BuyDbrCard() {
  const { isConnected } = useAccount();
  const queryClient = useQueryClient();
  const dbrPrice = useDbrPrice();
  const priceUsd = dbrPrice?.priceUsd ?? 0;
  const prices = usePrices();
  const dolaPrice = useDolaPrice();

  const [token, setToken] = useState<BuyToken>(BUY_TOKENS[0]);
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(DEFAULT_SLIPPAGE_BPS);
  const [customSlippage, setCustomSlippage] = useState("");

  // balances for the selected token (native vs ERC20)
  const nativeBal = useNativeBalance();
  const erc20Bal = useTokenBalance(token.isNative ? undefined : token.address, token.decimals);
  const erc20Raw = useTokenBalanceRaw(token.isNative ? undefined : token.address);
  const balance = token.isNative ? nativeBal : erc20Bal;
  const tokenPriceUsd = (token.priceKey ? prices[token.priceKey] : undefined) ?? prices[token.symbol] ?? 0;

  // debounce the amount fed to the quote
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const id = setTimeout(() => setDebounced(amount), 350);
    return () => clearTimeout(id);
  }, [amount]);

  const { quote, isLoading, isError } = useDbrQuote(token, debounced, slippageBps);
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

  // The rate this purchase locks in. A DBR is the right to borrow 1 DOLA for a
  // year, so the DOLA paid per DBR *is* the annual rate — the same identity the
  // protocol banner uses when it reports priceDola × 100 as the fixed rate.
  // Bigger orders get a worse fill, which shows up here as a higher rate.
  const spotRatePerc = (dbrPrice?.priceDola ?? 0) * 100;
  const lockedRatePerc = useMemo(() => {
    const spent = parseFloat(debounced) || 0; // the amount the quote is for
    if (!quote || quote.amountOut <= 0 || spent <= 0) return null;
    const dolaSpent =
      token.symbol === "DOLA" ? spent : (spent * tokenPriceUsd) / (dolaPrice || 1);
    return dolaSpent > 0 ? (dolaSpent / quote.amountOut) * 100 : null;
  }, [quote, debounced, token.symbol, tokenPriceUsd, dolaPrice]);

  // tint once the fill drifts meaningfully above the spot rate
  const rateTone =
    lockedRatePerc == null || spotRatePerc <= 0
      ? "text-foreground"
      : lockedRatePerc > spotRatePerc * 1.25
        ? "text-destructive"
        : lockedRatePerc > spotRatePerc * 1.05
          ? "text-amber-500"
          : "text-foreground";

  function applyCustomSlippage(v: string) {
    setCustomSlippage(v);
    const perc = parseFloat(v);
    if (!isFinite(perc) || perc <= 0) return;
    setSlippageBps(Math.min(MAX_SLIPPAGE_BPS, Math.round(perc * 100)));
  }

  function setMax() {
    if (balance <= 0) return;
    // native: leave a little ETH for gas (number). ERC20: use the exact on-chain
    // amount so it round-trips without overshooting the real balance.
    setAmount(token.isNative ? String(Math.max(0, balance - 0.01)) : formatUnits(erc20Raw, token.decimals));
  }

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Zap className="size-4 text-primary" />
          <h2 className="text-lg font-semibold">Get DBR</h2>
        </div>
        <span className="text-xs text-muted-foreground">via Enso routing, includes a 0.1% routing fee</span>
      </div>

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
          <TokenSelect token={token} onSelect={setToken} />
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
              shortenNumber(quote.amountOut, 2)
            ) : (
              "0.0"
            )}
          </span>
          <span className="flex items-center gap-1.5 rounded-full bg-primary/15 py-1.5 pl-1.5 pr-3 text-sm font-semibold text-primary">
            <TokenLogo src={DBR_LOGO} alt="DBR" size={22} />
            DBR
          </span>
        </div>
        {quote && priceUsd > 0 && (
          <div className="text-xs text-muted-foreground tabular-nums">
            ≈ {formatDollar(quote.amountOut * priceUsd, 2)}
          </div>
        )}
      </div>

      {/* slippage */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">Max slippage</span>
        <div className="flex items-center gap-1.5">
          {SLIPPAGE_PRESETS.map((bps) => (
            <button
              key={bps}
              onClick={() => {
                setSlippageBps(bps);
                setCustomSlippage("");
              }}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                slippageBps === bps && !customSlippage
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {bps / 100}%
            </button>
          ))}
          <span
            className={cn(
              "inline-flex items-center rounded-full border px-2 py-1 text-xs transition-colors",
              customSlippage
                ? "border-primary bg-primary/15 text-primary"
                : "border-border text-muted-foreground focus-within:text-foreground",
            )}
          >
            <input
              inputMode="decimal"
              placeholder="Custom"
              aria-label="Custom max slippage, percent"
              value={customSlippage}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "" || /^\d*\.?\d*$/.test(v)) applyCustomSlippage(v);
              }}
              className="w-14 bg-transparent text-center font-medium tabular-nums outline-none placeholder:text-muted-foreground"
            />
            {customSlippage && "%"}
          </span>
        </div>
      </div>

      {slippageBps > 500 && (
        <p className="text-xs text-amber-500">
          A {formatPercent(slippageBps / 100)} max slippage is high, you could get a much worse fill.
        </p>
      )}

      {/* details */}
      {quote && !quoting && (
        <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2 text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Fixed borrow rate locked in</span>
            <span className={cn("font-semibold tabular-nums", rateTone)}>
              {lockedRatePerc == null ? "—" : `~${formatPercent(lockedRatePerc)}`}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Min. received</span>
            <span className="tabular-nums">{shortenNumber(minReceived, 2)} DBR</span>
          </div>
        </div>
      )}
      {quote && !quoting && lockedRatePerc != null && (
        <p className="text-xs text-muted-foreground">
          The rate you lock in for a year of borrowing 1 DOLA per DBR. Larger buys move the pool,
          so they lock in a higher rate.
        </p>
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
          onClick={() =>
            run(`Buy DBR with ${token.symbol}`, () => executeDbrPurchase(token, amount, slippageBps), {
              needPoaFirst: true,
            })
          }
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Buying DBR…
            </>
          ) : insufficient ? (
            `Insufficient ${token.symbol}`
          ) : amountNum <= 0 ? (
            "Enter an amount"
          ) : (
            "Buy DBR"
          )}
        </Button>
      )}
    </Card>
  );
}
