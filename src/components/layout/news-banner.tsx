"use client";

import { createElement, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Coins, Sparkles, TrendingUp, Sun, Moon, ChevronLeft, ChevronRight } from "lucide-react";
import { useSDolaStats, useInvData, useTopNetYieldMarket } from "@/hooks/use-news";
import { usePrices } from "@/hooks/use-rewards";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent } from "@/lib/format";

const FLIP_MS = 8000;

const GREETINGS: Record<string, string> = {
  gm: "Good morning",
  ga: "Good afternoon",
  ge: "Good evening",
  gn: "Good night",
};

function greeting(date: Date): string {
  const h = date.getHours();
  if (h < 5) return "gn";
  if (h < 12) return "gm";
  if (h < 18) return "ga";
  if (h < 23) return "ge";
  return "gn";
}

/** CoinGecko INV price-chart widget (loads its script once; theme-aware). */
function InvPriceWidget() {
  const { resolvedTheme } = useTheme();
  useEffect(() => {
    const SRC = "https://widgets.coingecko.com/gecko-coin-price-chart-widget.js";
    if (!document.querySelector(`script[src="${SRC}"]`)) {
      const s = document.createElement("script");
      s.src = SRC;
      s.async = true;
      document.body.appendChild(s);
    }
  }, []);
  return createElement("gecko-coin-price-chart-widget" as never, {
    locale: "en",
    "dark-mode": resolvedTheme === "dark" ? "true" : "false",
    "transparent-background": "true",
    "coin-id": "inverse-finance",
    "initial-currency": "usd",
    width: "300",
    height: "200",
  });
}

/** Small labelled stat used inside the banner popovers. */
function PopStat({ label, value, accent }: { label: string; value: React.ReactNode; accent?: boolean }) {
  return (
    <div className="rounded-lg border border-border/60 bg-background/40 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className={cn("text-sm font-semibold tabular-nums", accent && "text-success")}>{value}</div>
    </div>
  );
}

type NewsItem = {
  key: string;
  icon: React.ReactNode;
  content: React.ReactNode;
  onClick?: () => void;
  popover?: React.ReactNode;
};

export function NewsBanner() {
  const router = useRouter();
  const { apy: sDolaApy, tvl: sDolaTvl } = useSDolaStats();
  const inv = useInvData();
  const prices = usePrices();
  const { market: topMarket, netApy, tvl: topTvl } = useTopNetYieldMarket();

  // current time, refreshed every 30s for the greeting item
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    setNow(new Date());
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  const invPrice = inv.price ?? prices["inverse-finance"];

  const items = useMemo<NewsItem[]>(() => {
    const list: NewsItem[] = [];

    if (now) {
      const time = now.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", hour12: true });
      const greet = greeting(now);
      const fullDate = now.toLocaleDateString([], {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      });
      const isDay = ["gm", "ga"].includes(greet);
      const GreetIcon = isDay ? Sun : Moon;
      list.push({
        key: "greeting",
        icon: <GreetIcon className="size-3.5 text-amber-400" />,
        content: (
          <span>
            <span className="font-semibold lowercase">{greet}</span>{" "}
            <span className="text-muted-foreground">· {time}</span>
          </span>
        ),
        popover: (
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-400/15 text-amber-400">
              <GreetIcon className="size-5" />
            </span>
            <div className="space-y-0.5">
              <div className="text-base font-semibold">{GREETINGS[greet] ?? "Hello"}</div>
              <div className="text-sm text-muted-foreground">{fullDate}</div>
              <div className="text-sm text-muted-foreground tabular-nums">{time}</div>
            </div>
          </div>
        ),
      });
    }

    if (sDolaApy !== undefined && sDolaApy > 0) {
      list.push({
        key: "sdola",
        icon: <Coins className="size-3.5 text-primary" />,
        content: (
          <span>
            sDOLA APY <span className="font-semibold text-success">{formatPercent(sDolaApy)}</span>
          </span>
        ),
        popover: (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Coins className="size-4" />
              </span>
              <span className="font-semibold">Stake DOLA (sDOLA)</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <PopStat label="APY" value={formatPercent(sDolaApy)} accent />
              <PopStat label="TVL" value={sDolaTvl ? formatDollar(sDolaTvl, 2, true) : "—"} />
            </div>
            <p className="text-xs text-muted-foreground">
              Stake DOLA for sDOLA and earn real yield without lockup.
            </p>
            <Button asChild className="w-full">
              <a href="https://earn.inverse.finance" target="_blank" rel="noreferrer">
                Start earning
              </a>
            </Button>
          </div>
        ),
      });
    }

    if (invPrice && invPrice > 0) {
      const ch = inv.change24h;
      list.push({
        key: "inv",
        icon: <Sparkles className="size-3.5 text-primary" />,
        content: (
          <span>
            INV <span className="font-semibold">{formatDollar(invPrice, invPrice < 10 ? 3 : 2)}</span>
            {ch !== undefined && (
              <span className={cn("ml-1 font-medium", ch >= 0 ? "text-success" : "text-destructive")}>
                ({ch >= 0 ? "+" : ""}
                {ch.toFixed(2)}%)
              </span>
            )}
          </span>
        ),
        popover: (
          <div className="space-y-2">
            <InvPriceWidget />
          </div>
        ),
      });
    }

    if (topMarket && netApy > 0) {
      list.push({
        key: "topyield",
        icon: <TrendingUp className="size-3.5 text-success" />,
        content: (
          <span>
            Top leveraged yield: <span className="font-semibold">{topMarket.name}</span>{" "}
            <span className="font-semibold text-success">{formatPercent(netApy)}</span>
          </span>
        ),
        popover: (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <AssetIcon market={topMarket} size={28} />
              <span className="font-semibold">{topMarket.name}</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <PopStat label="Net APY (max lev.)" value={formatPercent(netApy)} accent />
              <PopStat label="TVL" value={topTvl ? formatDollar(topTvl, 2, true) : "—"} />
            </div>
            <p className="text-xs text-muted-foreground">
              The highest net APY on FiRM right now, loop {topMarket.name} at max leverage to capture it.
            </p>
            <Button className="w-full" onClick={() => router.push(`/markets/${encodeURIComponent(topMarket.name)}`)}>
              Open {topMarket.name} market
            </Button>
          </div>
        ),
      });
    }

    return list;
  }, [now, sDolaApy, invPrice, inv.change24h, topMarket, netApy, router]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  // keep index in range as items load in
  useEffect(() => {
    if (index >= items.length && items.length > 0) setIndex(0);
  }, [items.length, index]);

  // close any open popover when the displayed item changes
  useEffect(() => setOpen(false), [index]);

  // auto-advance unless paused, hovered, or a popover is open
  useEffect(() => {
    if (paused || open || items.length <= 1) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % items.length), FLIP_MS);
    return () => clearInterval(id);
  }, [paused, open, items.length]);

  // close popover on outside click / Escape
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (items.length === 0) return null;
  const item = items[Math.min(index, items.length - 1)];
  const interactive = !!item.onClick || !!item.popover;

  const activate = () => {
    if (item.onClick) item.onClick();
    else if (item.popover) setOpen((o) => !o);
  };

  // manual cycling (prev/next arrows around the dots)
  const go = (dir: number) => setIndex((i) => (i + dir + items.length) % items.length);
  const multiple = items.length > 1;

  return (
    <div
      ref={ref}
      className={cn(
        // mobile: full-width sticky bar tucked right under the navbar
        "sticky top-16 z-30 w-full border-b border-border/60 bg-card/95 backdrop-blur-md",
        // desktop: floating pill, top-right below the navbar
        "sm:fixed sm:inset-auto sm:right-6 sm:top-20 sm:w-auto sm:border-0 sm:bg-transparent sm:backdrop-blur-none",
      )}
      style={{ perspective: "600px" }}
    >
      <div
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onClick={activate}
        onKeyDown={(e) => {
          if (interactive && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            activate();
          }
        }}
        className={cn(
          "flex w-full items-center justify-center gap-2 px-4 py-2 text-sm transition-colors",
          // desktop: rounded pill chrome
          "sm:w-auto sm:justify-start sm:rounded-full sm:border sm:border-border/70 sm:bg-card/90 sm:py-2 sm:pl-3 sm:pr-3.5 sm:shadow-lg sm:backdrop-blur-md",
          interactive && "cursor-pointer sm:hover:border-primary/50",
        )}
        aria-live="polite"
      >
        <span className="flex size-5 shrink-0 items-center justify-center">{item.icon}</span>
        <span key={`${item.key}-${index}`} className="news-flip-in inline-block whitespace-nowrap tabular-nums">
          {item.content}
        </span>
        {/* progress dots + manual prev/next (arrows reveal on hover) */}
        <span className="group/nav ml-1 flex shrink-0 items-center gap-0.5">
          {multiple && (
            <button
              type="button"
              aria-label="Previous"
              onClick={(e) => {
                e.stopPropagation();
                go(-1);
              }}
              className="flex size-4 items-center justify-center rounded text-muted-foreground transition-opacity hover:text-foreground sm:opacity-0 sm:group-hover/nav:opacity-100"
            >
              <ChevronLeft className="size-3.5" />
            </button>
          )}
          <span className="flex items-center gap-1">
            {items.map((it, i) => (
              <span
                key={it.key}
                className={cn(
                  "size-1 rounded-full transition-colors",
                  i === index ? "bg-primary" : "bg-muted-foreground/30",
                )}
              />
            ))}
          </span>
          {multiple && (
            <button
              type="button"
              aria-label="Next"
              onClick={(e) => {
                e.stopPropagation();
                go(1);
              }}
              className="flex size-4 items-center justify-center rounded text-muted-foreground transition-opacity hover:text-foreground sm:opacity-0 sm:group-hover/nav:opacity-100"
            >
              <ChevronRight className="size-3.5" />
            </button>
          )}
        </span>
      </div>

      {open && item.popover && (
        <div className="absolute right-2 top-full z-40 mt-2 w-80 max-w-[calc(100vw-1rem)] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-xl sm:right-0">
          {item.popover}
        </div>
      )}
    </div>
  );
}
