"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { AlertTriangle, ArrowDown, ChevronDown, Loader2, Zap } from "lucide-react";
import { formatUnits, getAddress, isAddress, type Address } from "viem";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { AssetIcon } from "@/components/markets/asset-icon";
import { useEnsoSwapQuote, useBuyTokenBalances, useCustomToken, type TokenBalance } from "@/hooks/use-enso";
import { useTokenBalance, useTokenBalanceRaw, useNativeBalance } from "@/hooks/use-token-balance";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useConnectModalAside } from "@/hooks/use-connect-modal-aside";
import { BUY_TOKENS, DEFAULT_DBR_SLIPPAGE_BPS, executeEnsoSwap, llamaTokenIcon, type BuyToken } from "@/lib/enso";
import type { FirmMarket } from "@/types/firm";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortAddress, shortenNumber } from "@/lib/format";

const SLIPPAGE_PRESETS = [50, 100, 200]; // bps

/** `amount` cut to at most `decimals` fractional places, so it parses exactly for the token. */
function fitDecimals(amount: string, decimals: number): string {
  const [int, frac] = amount.split(".");
  if (frac === undefined || frac.length <= decimals) return amount;
  return decimals > 0 ? `${int}.${frac.slice(0, decimals)}` : int;
}

/** A token's logo, falling back to DefiLlama's icon for its address, then to its initial. */
function TokenLogo({ src, address, alt, size = 20 }: { src?: string; address?: string; alt: string; size?: number }) {
  const sources = useMemo(
    () => [...new Set([src, address ? llamaTokenIcon(address) : undefined].filter((x): x is string => !!x))],
    [src, address],
  );
  const [failed, setFailed] = useState<string[]>([]);
  const current = sources.find((x) => !failed.includes(x));
  if (!current) {
    return (
      <span
        className="flex shrink-0 items-center justify-center rounded-full bg-secondary text-[10px] font-bold uppercase text-muted-foreground ring-1 ring-border/60"
        style={{ width: size, height: size }}
      >
        {alt.slice(0, 1)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={current}
      alt={alt}
      width={size}
      height={size}
      onError={() => setFailed((f) => [...f, current])}
      className="shrink-0 rounded-full bg-secondary object-contain ring-1 ring-border/60"
      style={{ width: size, height: size }}
    />
  );
}

function TokenRow({
  token,
  selected,
  balance,
  onClick,
}: {
  token: BuyToken;
  selected: boolean;
  balance?: TokenBalance;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent",
        selected && "bg-accent/50 font-semibold",
      )}
    >
      <TokenLogo src={token.logo} address={token.isNative ? undefined : token.address} alt={token.symbol} size={20} />
      <span className="min-w-0 leading-tight">
        <span className="flex items-center gap-1.5">
          <span className="truncate">{token.symbol}</span>
          {token.isCustom && (
            <span className="shrink-0 rounded bg-warning/15 px-1 text-[10px] font-medium text-warning">Unlisted</span>
          )}
        </span>
        {token.isCustom && (
          <span className="block truncate text-[11px] font-normal text-muted-foreground">
            {token.name && token.name !== token.symbol && `${token.name} · `}
            {shortAddress(token.address, 4, false)}
          </span>
        )}
      </span>
      {balance && balance.balance > 0 && (
        <span className="ml-auto shrink-0 text-right leading-tight">
          <span className="block tabular-nums">{shortenNumber(balance.balance, balance.balance < 1 ? 4 : 2)}</span>
          {balance.usd > 0 && (
            <span className="block text-[11px] font-normal text-muted-foreground tabular-nums">
              {formatDollar(balance.usd, 2)}
            </span>
          )}
        </span>
      )}
    </button>
  );
}

function Note({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "error" }) {
  return (
    <p
      className={cn(
        "flex items-center gap-1.5 px-3 py-2.5 text-xs",
        tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

/**
 * The input-token picker. Its box searches the listed tokens and also takes a
 * pasted address, which is read on-chain as an ERC-20 to zap from any token.
 */
function TokenSelect({
  token,
  tokens,
  collateral,
  collateralSymbol,
  onSelect,
}: {
  token: BuyToken;
  tokens: BuyToken[];
  /** the zap's output, which can't be its input too */
  collateral: Address;
  collateralSymbol: string;
  onSelect: (t: BuyToken) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);
  const balances = useBuyTokenBalances();
  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [open]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const pick = (t: BuyToken) => {
    onSelect(t);
    close();
  };

  const q = query.trim();
  const pasted = isAddress(q) ? getAddress(q) : undefined;
  const listedMatch = pasted ? tokens.find((t) => t.address.toLowerCase() === pasted.toLowerCase()) : undefined;
  const isCollateral = !!pasted && pasted.toLowerCase() === collateral.toLowerCase();
  const lookup = useCustomToken(pasted && !listedMatch && !isCollateral ? pasted : undefined);
  const shown = pasted
    ? listedMatch
      ? [listedMatch]
      : []
    : tokens.filter((t) => t.symbol.toLowerCase().includes(q.toLowerCase()));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => (open ? close() : setOpen(true))}
        className="flex h-9 items-center gap-1.5 rounded-full bg-secondary pl-1.5 pr-3 text-sm font-semibold text-secondary-foreground hover:bg-secondary/70"
      >
        <TokenLogo src={token.logo} address={token.isNative ? undefined : token.address} alt={token.symbol} size={22} />
        <span className="max-w-[7rem] truncate">{token.symbol}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </button>
      {open && (
        <div className="absolute right-0 z-20 mt-1 w-72 overflow-hidden rounded-lg border border-border bg-popover shadow-lg">
          <div className="border-b border-border p-2">
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && close()}
              placeholder="Search or paste a token address"
              autoComplete="off"
              spellCheck={false}
              className="h-8 text-xs"
            />
          </div>
          <div className="max-h-72 overflow-y-auto">
            {/* a pasted token stays pickable until another one replaces it */}
            {token.isCustom && !q && <TokenRow token={token} selected onClick={() => pick(token)} />}
            {shown.map((t) => (
              <TokenRow
                key={t.ensoAddress}
                token={t}
                selected={t.ensoAddress === token.ensoAddress}
                balance={balances[t.symbol]}
                onClick={() => pick(t)}
              />
            ))}
            {pasted && !listedMatch && (
              isCollateral ? (
                <Note>That&apos;s {collateralSymbol}, the token you&apos;re zapping into.</Note>
              ) : lookup.status === "ok" ? (
                <TokenRow
                  token={lookup.token}
                  selected={lookup.token.ensoAddress === token.ensoAddress}
                  balance={{ balance: lookup.balance, usd: 0 }}
                  onClick={() => pick(lookup.token)}
                />
              ) : lookup.status === "invalid" ? (
                <Note tone="error">No ERC-20 token at this address on Ethereum.</Note>
              ) : (
                <Note>
                  <Loader2 className="size-3.5 animate-spin" /> Looking up the token…
                </Note>
              )
            )}
            {!pasted && q && shown.length === 0 && (
              <Note>
                {!/^0x/i.test(q)
                  ? "No listed token matches. Paste a token's address to zap from it."
                  : /^0x[0-9a-f]{40}$/i.test(q)
                    ? "That address fails its checksum, check it was copied in full."
                    : "Paste the full token address (0x and 40 characters)."}
              </Note>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Zap-in modal: route any supported token into the market's collateral via Enso,
 * delivering it to the wallet so it can then be deposited with the normal form.
 */
export function ZapInModal({
  market,
  open,
  onOpenChange,
  onDone,
}: {
  market: FirmMarket;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: () => void;
}) {
  const { isConnected } = useAccount();
  const queryClient = useQueryClient();

  const collateralAddr = market.collateral as Address;
  const collateralSymbol = market.underlying?.symbol || market.collateralSymbol || market.name;

  // exclude the collateral itself from the input list (no point zapping X → X)
  const tokens = useMemo(
    () => BUY_TOKENS.filter((t) => t.address.toLowerCase() !== collateralAddr.toLowerCase()),
    [collateralAddr],
  );

  // the dialog steps aside while the wallet connects (its content unmounts meanwhile): what's picked
  // and typed is kept here, above it, and is there again when it comes back
  const aside = useConnectModalAside(open);
  const [token, setToken] = useState<BuyToken>(tokens[0]);
  const [amount, setAmount] = useState("");
  const [slippageBps, setSlippageBps] = useState(DEFAULT_DBR_SLIPPAGE_BPS);

  // back to the first listed token when the pick no longer fits (another market's
  // list, or a pasted token that is this market's collateral); a pasted one stays
  useEffect(() => {
    const isCollateral = token.address.toLowerCase() === collateralAddr.toLowerCase();
    const listed = tokens.some((t) => t.ensoAddress === token.ensoAddress);
    if (isCollateral || (!listed && !token.isCustom)) setToken(tokens[0]);
  }, [tokens, token, collateralAddr]);

  const selectToken = (t: BuyToken) => {
    setToken(t);
    // an amount typed for an 18-decimal token can have more places than this one
    setAmount((a) => fitDecimals(a, t.decimals));
  };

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
    collateralAddr,
    market.decimals,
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
    onDone?.();
  }, { market });

  const insufficient = amountNum > balance;
  const canZap = isConnected && amountNum > 0 && !insufficient && !!quote && !quoting;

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
    <Dialog open={aside.open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" onCloseAutoFocus={aside.onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Zap className="size-4" />
            </span>
            Zap into {collateralSymbol}
          </DialogTitle>
          <DialogDescription>
            Convert any token into {collateralSymbol} via Enso routing which includes a 0.1% routing fee. The collateral lands in your wallet — then
            deposit it below. Pick a listed token or paste any token&apos;s address.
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
                if (v === "" || /^\d*\.?\d*$/.test(v)) setAmount(fitDecimals(v, token.decimals));
              }}
              className="h-11 border-0 bg-transparent px-0 text-2xl font-semibold tabular-nums shadow-none focus-visible:ring-0"
            />
            <TokenSelect
              token={token}
              tokens={tokens}
              collateral={collateralAddr}
              collateralSymbol={collateralSymbol}
              onSelect={selectToken}
            />
          </div>
          {token.isCustom && (
            <p className="flex items-center gap-1.5 text-xs text-warning">

              <span>
                Note: self-imported token
              </span>
            </p>
          )}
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
            <span className="flex items-center gap-1.5 rounded-full bg-secondary py-1.5 pl-1.5 pr-3 text-sm font-semibold">
              <AssetIcon market={market} size={22} />
              {collateralSymbol}
            </span>
          </div>
          {quote && market.price > 0 && (
            <div className="text-xs text-muted-foreground tabular-nums">
              ≈ {formatDollar(quote.amountOut * market.price, 2)}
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
                1 {token.symbol} ≈ {shortenNumber(quote.rate, 4)} {collateralSymbol}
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
                {shortenNumber(minReceived, 4)} {collateralSymbol}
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
            disabled={!canZap || isPending}
            onClick={() =>
              run(
                `Zap ${token.symbol} → ${collateralSymbol}`,
                () => executeEnsoSwap(token, amount, collateralAddr, slippageBps),
                { needPoaFirst: true },
              )
            }
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" /> Zapping…
              </>
            ) : insufficient ? (
              `Insufficient ${token.symbol}`
            ) : amountNum <= 0 ? (
              "Enter an amount"
            ) : (
              `Zap into ${collateralSymbol}`
            )}
          </Button>
        )}
      </DialogContent>
    </Dialog>
  );
}
