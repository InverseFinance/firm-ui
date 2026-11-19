"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ExternalLink, HandCoins, ShieldCheck, Vote } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  BuyInvPanel,
  TokenLogo,
  INV_LOGO,
  INV_TARGET,
  SINV_TARGET,
} from "@/components/community/buy-inv-panel";
import { FirmInvPanel } from "@/components/inv/firm-inv-panel";
import { SInvPanel } from "@/components/inv/sinv-panel";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { useInvStaking } from "@/hooks/use-inv-staking";
import { useMarkets } from "@/hooks/use-markets";
import { usePrices } from "@/hooks/use-rewards";
import { formatDollar, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const MONOLITH_URL = "https://app.monolith.market/1/coin/v1-0";
const SINV_URL = "https://www.inverse.finance/sINV";
const INV_DOCS = "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/inv";
const SINV_LOGO = "https://www.inverse.finance/assets/sINVx128.png";
const DBR_LOGO = "https://www.inverse.finance/assets/v2/dbr.webp";

// the tabs below, addressable by hash: /inv#sinv opens sINV staking (the header's Earn > sINV)
const TABS = ["buy", "sinv", "firm"] as const;
type Tab = (typeof TABS)[number];
const isTab = (v: string): v is Tab => (TABS as readonly string[]).includes(v);

/**
 * The open tab, kept in the URL's hash like the Community and Security pages' tabs.
 * A Next <Link> to a hash of the page it's already on (the header's Earn > sINV, the
 * revenue-sharing line) changes the URL with pushState, which fires no hashchange,
 * so a click on a link to one of these tabs selects it too (and scrolls to it).
 */
function useHashTab(): [Tab, (v: string) => void] {
  const [tab, setTab] = useState<Tab>("buy");

  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.slice(1);
      if (isTab(h)) setTab(h);
      // back to plain /inv
      else if (!h) setTab("buy");
    };
    const onClick = (e: MouseEvent) => {
      // a link opened in a new tab or window leaves this page as it is
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(link instanceof HTMLAnchorElement) || link.target === "_blank") return;
      const url = new URL(link.href);
      const h = url.hash.slice(1);
      if (url.origin !== window.location.origin || url.pathname !== window.location.pathname || !isTab(h)) return;
      setTab(h);
      // Next scrolls to a new hash, not to the one the URL already has: do it then,
      // once the click's updates (the mobile menu closing) are in
      if (url.hash === window.location.hash) {
        setTimeout(() => document.getElementById(h)?.scrollIntoView());
      }
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", fromHash);
      document.removeEventListener("click", onClick);
    };
  }, []);

  const selectTab = (v: string) => {
    if (!isTab(v)) return;
    setTab(v);
    window.history.replaceState(null, "", `#${v}`);
  };

  return [tab, selectTab];
}

function ApyStat({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="flex-1 rounded-xl border border-border/70 bg-muted/30 p-3 text-center">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      {loading ? (
        <Skeleton className="mx-auto mt-1.5 h-6 w-16" />
      ) : (
        <div className="mt-0.5 text-lg font-semibold tabular-nums text-success">{value}</div>
      )}
    </div>
  );
}

/** One of the three ways to hold INV: what it earns, and what it costs you in votes. */
function HoldingCard({
  logo,
  name,
  yieldLine,
  votes,
  votesOk,
}: {
  logo: string;
  name: string;
  yieldLine: string;
  votes: string;
  votesOk: boolean;
}) {
  return (
    <div className="flex gap-3 rounded-xl border border-border/60 bg-muted/20 p-3">
      <TokenLogo src={logo} alt="" size={26} />
      <div className="min-w-0 space-y-1">
        <div className="text-sm font-semibold">{name}</div>
        <p className="text-xs leading-relaxed text-muted-foreground">{yieldLine}</p>
        <p className={cn("text-xs leading-relaxed", votesOk ? "text-success" : "text-amber-500")}>
          {votes}
        </p>
      </div>
    </div>
  );
}

export function InvView() {
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;
  const sInv = useInvStaking();
  const { markets } = useMarkets();
  // the FiRM INV market is where INV is deposited to earn claimable DBR
  const invMarket = markets.find((m) => m.isInv);
  const dbrApr = (invMarket?.supplyApy ?? 0) + (invMarket?.extraApy ?? 0);
  // sINV's headline yield, as in the header's Earn menu: realized, else projected
  const sInvApy = sInv.apy > 0 ? sInv.apy : sInv.projectedApy;
  const [tab, selectTab] = useHashTab();

  return (
    <Card className="space-y-5 p-6">
      {/* what INV is — mirrors the Community > Tokens card */}
      <div className="flex items-start gap-4">
        <TokenLogo src={INV_LOGO} alt="INV" size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold">INV</h2>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              Governance token
            </span>
          </div>
          {invPrice > 0 && (
            <p className="mt-0.5 text-sm tabular-nums text-muted-foreground">{formatDollar(invPrice, 2)}</p>
          )}
        </div>
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">
        INV is the governance token of the Inverse Finance DAO, which owns and steers FiRM. Holders shape the
        protocol through fully onchain governance and signal preferences on token-gated community polls.
      </p>

      <ul className="space-y-2.5 text-sm">
        <li className="flex items-start gap-2.5">
          <Vote className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">Governance &amp; voting</span>, vote on{" "}
            <b>onchain proposals</b> on the{" "}
            <Link href="https://dao.inverse.finance/governance" className="text-primary hover:underline">
              Governance portal
            </Link>{" "}
            and weigh in on <b>offchain token-gated polls</b> in the{" "}
            <Link href="/community#polls" className="text-primary hover:underline">
              Community portal
            </Link>
            .
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">Borrow against it</span>, INV can be used as
            collateral with a 65% collateral factor on the sister project{" "}
            <a href={MONOLITH_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              Monolith protocol
              <ExternalLink className="ml-0.5 inline size-3 align-[-1px]" />
            </a>
            .
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <HandCoins className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">Revenue sharing (sINV)</span>, stake INV in the{" "}
            <Link href="/inv#sinv" className="text-primary hover:underline">
              sINV vault
            </Link>{" "}
            to earn a share of FiRM&apos;s DBR revenue, auto-compounded into more INV
            {sInv.isLoading ? (
              <>
                {/* Skeleton's look on a span: Skeleton is a div, which can't sit in this line */}
                , currently <span className="inline-block h-4 w-20 animate-pulse rounded-md bg-muted/60 align-[-3px]" />
              </>
            ) : (
              sInvApy > 0 && (
                <>
                  , currently{" "}
                  <span className="whitespace-nowrap font-semibold tabular-nums text-success">
                    {formatPercent(sInvApy)} APY
                  </span>
                </>
              )
            )}
            .
          </span>
        </li>
      </ul>



      {/* the three ways to hold it, and the trade-off each one makes */}
      <div className="space-y-3 border-t border-border/60 pt-5">
        <div>
          <h3 className="text-sm font-semibold">INV and staking options</h3>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Below are the three options: native INV, sINV vault or FiRM deposit. All three keep you exposed to INV. What changes is how the yield reaches you, and whether you can still vote while you earn it.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <HoldingCard
            logo={INV_LOGO}
            name="INV"
            yieldLine="The governance token itself, earns nothing on its own."
            votes="Full voting power"
            votesOk
          />
          <HoldingCard
            logo={SINV_LOGO}
            name="sINV"
            yieldLine="Auto-compounding vault for INV, no manual claims needed."
            votes="Voting power unavailable"
            votesOk={false}
          />
          <HoldingCard
            logo={DBR_LOGO}
            name="INV on FiRM"
            yieldLine="INV deposits on FiRM give DBR rewards, manual claim needed."
            votes="Voting power kept"
            votesOk
          />
        </div>
      </div>

      {/* one surface for all three actions */}
      <Tabs value={tab} onValueChange={selectTab} className="relative border-t border-border/60 pt-5">
        {/* what /inv#buy, #sinv and #firm scroll to, clear of the sticky header and the
            news banner under it (a bar on mobile, a pill on desktop) */}
        {TABS.map((t) => (
          <span key={t} id={t} aria-hidden className="absolute top-0 scroll-mt-28" />
        ))}
        <TabsList className="grid h-auto w-full grid-cols-3">
          <TabsTrigger value="buy">Buy</TabsTrigger>
          <TabsTrigger value="sinv">Stake (sINV)</TabsTrigger>
          <TabsTrigger value="firm">Stake (FiRM)</TabsTrigger>
        </TabsList>

        <TabsContent value="buy" className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Swap any supported token into INV or sINV in one transaction, routed by Enso. It lands straight in
            your wallet.
          </p>
          <ErrorBoundary name="Buy INV">
            <BuyInvPanel targets={[INV_TARGET, SINV_TARGET]} />
          </ErrorBoundary>
        </TabsContent>

        <TabsContent value="sinv" className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Stake INV into sINV, a yield-bearing vault whose exchange rate rises as DBR revenue accrues.
            Rewards compound for you, with nothing to claim, but you can&apos;t use your voting power while
            staked.
          </p>
          <div className="flex gap-2">
            <ApyStat label="sINV APY" value={formatPercent(sInv.apy)} loading={sInv.isLoading} />
            <ApyStat label="Projected APY" value={formatPercent(sInv.projectedApy)} loading={sInv.isLoading} />
            <ApyStat label="TVL" value={formatDollar(sInv.tvlUsd, 2, true)} loading={sInv.isLoading} />
          </div>
          <ErrorBoundary name="sINV staking">
            <SInvPanel />
          </ErrorBoundary>
        </TabsContent>

        <TabsContent value="firm" className="mt-4 space-y-4">
          <p className="text-sm leading-relaxed text-muted-foreground">
            Deposit INV in the FiRM INV market to earn DBR you claim yourself. The advantage is that you keep
            your voting rights this way.
          </p>
          <div className="flex gap-2">
            <ApyStat
              label="DBR rewards APY"
              value={dbrApr > 0 ? formatPercent(dbrApr) : "—"}
              loading={!invMarket}
            />
          </div>
          <ErrorBoundary name="FiRM INV staking" resetKeys={[invMarket?.address]}>
            <FirmInvPanel market={invMarket} dbrApr={dbrApr} />
          </ErrorBoundary>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" asChild>
              <Link href="/markets/INV">
                Full INV market page <ArrowUpRight className="size-4" />
              </Link>
            </Button>
          </div>
        </TabsContent>
      </Tabs>
    </Card>
  );
}
