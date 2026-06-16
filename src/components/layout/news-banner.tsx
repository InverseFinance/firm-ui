"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Coins, Sparkles, TrendingUp, Sun, Moon } from "lucide-react";
import { useSDolaApy, useInvData, useTopNetYieldMarket } from "@/hooks/use-news";
import { usePrices } from "@/hooks/use-rewards";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent } from "@/lib/format";

const FLIP_MS = 8000;

function greeting(date: Date): string {
  const h = date.getHours();
  if (h < 5) return "gn";
  if (h < 12) return "gm";
  if (h < 18) return "ga";
  if (h < 23) return "ge";
  return "gn";
}

type NewsItem = {
  key: string;
  icon: React.ReactNode;
  content: React.ReactNode;
  onClick?: () => void;
};

export function NewsBanner() {
  const router = useRouter();
  const sDolaApy = useSDolaApy();
  const inv = useInvData();
  const prices = usePrices();
  const { market: topMarket, netApy } = useTopNetYieldMarket();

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
      list.push({
        key: "greeting",
        icon: ['gm', 'ga'].includes(greet) ? <Sun className="size-3.5 text-amber-400" /> : <Moon className="size-3.5 text-amber-400" />,
        content: (
          <span>
            <span className="font-semibold lowercase">{greet}</span>{" "}
            <span className="text-muted-foreground">· {time}</span>
          </span>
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
        onClick: () => window.open("https://earn.inverse.finance", "_blank", "noopener"),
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
      });
    }

    if (topMarket && netApy > 0) {
      list.push({
        key: "topyield",
        icon: <TrendingUp className="size-3.5 text-success" />,
        content: (
          <span>
            Top net-APY: <span className="font-semibold">{topMarket.name}</span>{" "}
            <span className="font-semibold text-success">{formatPercent(netApy)}</span>
          </span>
        ),
        onClick: () => router.push(`/markets/${encodeURIComponent(topMarket.name)}`),
      });
    }

    return list;
  }, [now, sDolaApy, invPrice, inv.change24h, topMarket, netApy, router]);

  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  // keep index in range as items load in
  useEffect(() => {
    if (index >= items.length && items.length > 0) setIndex(0);
  }, [items.length, index]);

  // auto-advance unless paused or hovered
  useEffect(() => {
    if (paused || items.length <= 1) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % items.length), FLIP_MS);
    return () => clearInterval(id);
  }, [paused, items.length]);

  if (items.length === 0) return null;
  const item = items[Math.min(index, items.length - 1)];
  const clickable = !!item.onClick;

  return (
    <div
      className={cn(
        // mobile: full-width sticky bar tucked right under the navbar
        "sticky top-16 z-30 w-full border-b border-border/60 bg-card/95 backdrop-blur-md",
        // desktop: floating pill, top-right below the navbar
        "sm:fixed sm:inset-auto sm:right-6 sm:top-20 sm:w-auto sm:border-0 sm:bg-transparent sm:backdrop-blur-none",
      )}
      style={{ perspective: "600px" }}
    >
      <div
        role={clickable ? "button" : undefined}
        tabIndex={clickable ? 0 : undefined}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
        onClick={item.onClick}
        onKeyDown={(e) => {
          if (clickable && (e.key === "Enter" || e.key === " ")) item.onClick?.();
        }}
        className={cn(
          "flex w-full items-center justify-center gap-2 px-4 py-2 text-sm transition-colors",
          // desktop: rounded pill chrome
          "sm:w-auto sm:justify-start sm:rounded-full sm:border sm:border-border/70 sm:bg-card/90 sm:py-2 sm:pl-3 sm:pr-3.5 sm:shadow-lg sm:backdrop-blur-md",
          clickable && "cursor-pointer sm:hover:border-primary/50",
        )}
        aria-live="polite"
      >
        <span className="flex size-5 shrink-0 items-center justify-center">{item.icon}</span>
        <span key={`${item.key}-${index}`} className="news-flip-in inline-block whitespace-nowrap tabular-nums">
          {item.content}
        </span>
        {/* progress dots */}
        <span className="ml-1 flex shrink-0 items-center gap-1">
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
      </div>
    </div>
  );
}
