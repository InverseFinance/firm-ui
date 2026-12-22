"use client";

// Enso swap into an Inverse token, with no surface of its own: the BuyInvModal
// wraps it in a dialog, the /inv page renders it inline in a card.
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { ArrowDown, ChevronDown, Loader2 } from "lucide-react";
import { formatUnits, type Address } from "viem";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useEnsoSwapQuote, useBuyTokenBalances } from "@/hooks/use-enso";
import { useTokenBalance, useTokenBalanceRaw, useNativeBalance } from "@/hooks/use-token-balance";
import { usePrices } from "@/hooks/use-rewards";
import { useSInvPosition } from "@/hooks/use-inv-staking";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { BUY_TOKENS, executeEnsoSwap, type BuyToken } from "@/lib/enso";
import { ADDRESSES } from "@/config/addresses";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

// INV-specific: tighter than the shared DEFAULT_DBR_SLIPPAGE_BPS, which still
// covers the collateral zaps where volatile pairs need more room.
const DEFAULT_SLIPPAGE_BPS = 30;
const SLIPPAGE_PRESETS = [10, 30, 50]; // bps
const MAX_SLIPPAGE_BPS = 5000; // 50%

export const INV_ADDRESS = ADDRESSES.INV as Address;
export const INV_LOGO = "https://www.inverse.finance/assets/inv-square-dark.jpeg";
export const SINV_LOGO = "https://www.inverse.finance/assets/sINVx128.png";

/** What the swap buys. */
export type SwapTarget = {
  symbol: string;
  address: Address;
  decimals: number;
  logo: string;
  /** key into the /api/prices map, for the USD estimate */
  priceKey?: string;
  /** sINV isn't in the price map — value it as INV × the vault's exchange rate */
  pricedViaSInvRate?: boolean;
};

export const INV_TARGET: SwapTarget = {
  symbol: "INV",
  address: INV_ADDRESS,
  decimals: 18,
  logo: INV_LOGO,
  priceKey: "inverse-finance",
};

export const SINV_TARGET: SwapTarget = {
  symbol: "sINV",
  address: ADDRESSES.sInv as Address,
  decimals: 18,
  logo: SINV_LOGO,
  pricedViaSInvRate: true,
};

export function TokenLogo({ src, alt, size = 20 }: { src: string; alt: string; size?: number }) {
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

/** What's picked and typed in the panel. */
export type BuyInvDraft = {
  target: SwapTarget;
  token: BuyToken;
  amount: string;
  slippageBps: number;
  customSlippage: string;
};

export function BuyInvPanel({
  targets = [INV_TARGET],
  active = true,
  initial,
  onDraftChange,
}: {
  /** destinations offered; a picker appears when there's more than one */
  targets?: SwapTarget[];
  /** false while a containing dialog is closed: pauses quoting */
  active?: boolean;
  /** where to start from (read on mount): a containing dialog's kept draft */
  initial?: BuyInvDraft;
  /** told of every change, for a containing dialog to keep the draft while its content is unmounted */
  onDraftChange?: (draft: BuyInvDraft) => void;
}) {
  const { isConnected } = useAccount();
  const queryClient = useQueryClient();
  const prices = usePrices();

  const [target, setTarget] = useState<SwapTarget>(initial?.target ?? targets[0]);

  // sINV has no entry in the price map; value it off the vault's exchange rate.
  // Only read that when a target actually needs it.
  const needsSInvRate = targets.some((t) => t.pricedViaSInvRate);
  const { exRate } = useSInvPosition(active && needsSInvRate);
  const invPrice = prices["inverse-finance"] ?? 0;
  const targetPrice = target.pricedViaSInvRate
    ? invPrice * exRate
    : ((target.priceKey ? prices[target.priceKey] : undefined) ?? 0);

  // no point buying the target with the target
  const tokens = useMemo(
    () => BUY_TOKENS.filter((t) => t.address.toLowerCase() !== target.address.toLowerCase()),
    [target.address],
  );

  const [token, setToken] = useState<BuyToken>(initial?.token ?? tokens[0]);
  // switching destination can invalidate the input token (buying X with X)
  useEffect(() => {
    if (!tokens.some((t) => t.address.toLowerCase() === token.address.toLowerCase())) {
      setToken(tokens[0]);
    }
  }, [tokens, token.address]);
  const [amount, setAmount] = useState(initial?.amount ?? "");
  const [slippageBps, setSlippageBps] = useState(initial?.slippageBps ?? DEFAULT_SLIPPAGE_BPS);
  const [customSlippage, setCustomSlippage] = useState(initial?.customSlippage ?? "");
  // an event, not a dependency: a callback made afresh on each render mustn't report again
  const reportDraft = useEffectEvent((draft: BuyInvDraft) => onDraftChange?.(draft));
  useEffect(() => {
    reportDraft({ target, token, amount, slippageBps, customSlippage });
  }, [target, token, amount, slippageBps, customSlippage]);

  const nativeBal = useNativeBalance();
  const erc20Bal = useTokenBalance(token.isNative ? undefined : token.address, token.decimals);
  const erc20Raw = useTokenBalanceRaw(token.isNative ? undefined : token.address);
  const balance = token.isNative ? nativeBal : erc20Bal;

  // a kept amount was settled already: quoted at once
  const [debounced, setDebounced] = useState(initial?.amount ?? "");
  useEffect(() => {
    const id = setTimeout(() => setDebounced(amount), 350);
    return () => clearTimeout(id);
  }, [amount]);

  const { quote, isLoading, isError } = useEnsoSwapQuote(
    token,
    debounced,
    target.address,
    target.decimals,
    slippageBps,
    active,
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

  function applyCustomSlippage(v: string) {
    setCustomSlippage(v);
    const perc = parseFloat(v);
    if (!isFinite(perc) || perc <= 0) return;
    setSlippageBps(Math.min(MAX_SLIPPAGE_BPS, Math.round(perc * 100)));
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
    <div className="space-y-4">
      {/* destination */}
      {targets.length > 1 && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground">Buy</span>
          <div className="inline-flex rounded-full border border-border/60 bg-muted/40 p-0.5 text-xs">
            {targets.map((t) => (
              <button
                key={t.symbol}
                type="button"
                onClick={() => setTarget(t)}
                className={cn(
                  "flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3 font-medium transition-colors",
                  t.symbol === target.symbol
                    ? "bg-background text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <TokenLogo src={t.logo} alt="" size={18} />
                {t.symbol}
              </button>
            ))}
          </div>
        </div>
      )}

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
            <TokenLogo src={target.logo} alt={target.symbol} size={22} />
            {target.symbol}
          </span>
        </div>
        {quote && targetPrice > 0 && (
          <div className="text-xs text-muted-foreground tabular-nums">
            ≈ {formatDollar(quote.amountOut * targetPrice, 2)}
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
          <div className="flex justify-between">
            <span className="text-muted-foreground">Rate</span>
            <span className="tabular-nums">
              1 {token.symbol} ≈ {shortenNumber(quote.rate, 4)} {target.symbol}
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
            <span className="tabular-nums">
              {shortenNumber(minReceived, 4)} {target.symbol}
            </span>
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
          onClick={() =>
            run(
              `Buy ${target.symbol} with ${token.symbol}`,
              () => executeEnsoSwap(token, amount, target.address, slippageBps),
              { needPoaFirst: true },
            )
          }
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Buying {target.symbol}…
            </>
          ) : insufficient ? (
            `Insufficient ${token.symbol}`
          ) : amountNum <= 0 ? (
            "Enter an amount"
          ) : (
            `Buy ${target.symbol}`
          )}
        </Button>
      )}
    </div>
  );
}
