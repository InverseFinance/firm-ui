"use client";

import { useState } from "react";
import { ArrowUpRight, ExternalLink, Layers, ShieldCheck, Sparkles, Vote, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BuyInvModal } from "@/components/community/buy-inv-modal";
import { JrDolaModal } from "@/components/community/jrdola-modal";
import { useDolaStaking } from "@/hooks/use-dola-staking";
import { useJdolaStaking } from "@/hooks/use-jdola";
import { usePrices } from "@/hooks/use-rewards";
import { formatDollar, formatPercent } from "@/lib/format";

const INV_LOGO = "https://www.inverse.finance/assets/inv-square-dark.jpeg";
const SDOLA_LOGO = "https://www.inverse.finance/assets/sDOLAx128.png";
const MONOLITH_URL = "https://app.monolith.market/1/coin/0";
const EARN_URL = "https://earn.inverse.finance";
const STABLE_YIELDS_URL = "https://stableyields.info";
const JRDOLA_DOCS_URL =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dola/jrdola";

function TokenLogo({ src, alt, size = 44 }: { src: string; alt: string; size?: number }) {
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

function InvCard() {
  const [buyOpen, setBuyOpen] = useState(false);
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-4">
        <TokenLogo src={INV_LOGO} alt="INV" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-lg font-semibold">INV</h3>
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
              Governance token
            </span>
          </div>
          {invPrice > 0 && (
            <p className="mt-0.5 text-sm text-muted-foreground tabular-nums">{formatDollar(invPrice, 2)}</p>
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
            <span className="font-medium text-foreground">Governance &amp; voting</span>, vote on onchain proposals
            and weigh in on token-gated polls in this Community portal.
          </span>
        </li>
        <li className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <span>
            <span className="font-medium text-foreground">Borrow against it</span>, INV can be used as collateral
            with a 65% collateral factor our the sister project{" "}
            <a href={MONOLITH_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
              Monolith protocol
              <ExternalLink className="ml-0.5 inline size-3 align-[-1px]" />
            </a>
            .
          </span>
        </li>
      </ul>

      <div className="flex flex-wrap items-center gap-2">
        <Button className="gap-1.5" onClick={() => setBuyOpen(true)}>
          <Wallet className="size-4" /> Buy INV
        </Button>
        <Button variant="outline" className="gap-1.5" asChild>
          <a href={MONOLITH_URL} target="_blank" rel="noreferrer">
            Borrow on Monolith <ArrowUpRight className="size-4" />
          </a>
        </Button>
      </div>

      <BuyInvModal open={buyOpen} onOpenChange={setBuyOpen} />
    </Card>
  );
}

function SDolaCard() {
  const { apy, projectedApy, tvlUsd, isLoading } = useDolaStaking();
  // headline APY: prefer the realized figure, fall back to the projection
  const headlineApy = apy > 0 ? apy : projectedApy;

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-4">
        <TokenLogo src={SDOLA_LOGO} alt="sDOLA" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-lg font-semibold">sDOLA</h3>
            <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-semibold text-emerald-500">
              Yield-bearing stablecoin
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">Staked DOLA savings</p>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">
        sDOLA is the yield-bearing version of DOLA, Inverse Finance&apos;s decentralized stablecoin. With sDOLA you get real-yield coming from DBR sales that auto-compounds, no lock-up, no
        claim process.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border/70 bg-muted/30 p-4">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="size-3.5" /> APY
          </div>
          {isLoading ? (
            <Skeleton className="mt-1 h-7 w-20" />
          ) : (
            <div className="mt-1 text-2xl font-semibold tabular-nums text-emerald-500">
              {formatPercent(headlineApy)}
            </div>
          )}
        </div>
        <div className="rounded-xl border border-border/70 bg-muted/30 p-4">
          <div className="text-xs text-muted-foreground">TVL</div>
          {isLoading ? (
            <Skeleton className="mt-1 h-7 w-24" />
          ) : (
            <div className="mt-1 text-2xl font-semibold tabular-nums">{formatDollar(tvlUsd, 2, true)}</div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button className="gap-1.5" asChild>
          <a href={EARN_URL} target="_blank" rel="noreferrer">
            Earn now <ArrowUpRight className="size-4" />
          </a>
        </Button>
        <Button variant="outline" className="gap-1.5" asChild>
          <a href={STABLE_YIELDS_URL} target="_blank" rel="noreferrer">
            Compare yields <ArrowUpRight className="size-4" />
          </a>
        </Button>
      </div>
    </Card>
  );
}

function JrDolaCard() {
  const [open, setOpen] = useState(false);
  const { totalApy, tvlUsd, isLoading } = useJdolaStaking();

  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-start gap-4">
        <TokenLogo src={SDOLA_LOGO} alt="jrDOLA" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-lg font-semibold">jrDOLA</h3>
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-semibold text-amber-500">
              Junior tranche
            </span>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">First-loss layer for DOLA</p>
        </div>
      </div>

      <p className="text-sm leading-relaxed text-muted-foreground">
        jrDOLA is the junior tranche of the DOLA savings system. It earns a boosted yield, DBR auction revenue on
        top of sDOLA&apos;s APY, in exchange for standing first in line to absorb any bad debt in governance-allowed markets.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl border border-border/70 bg-muted/30 p-4">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Sparkles className="size-3.5" /> APY
          </div>
          {isLoading ? (
            <Skeleton className="mt-1 h-7 w-20" />
          ) : (
            <div className="mt-1 text-2xl font-semibold tabular-nums text-emerald-500">{formatPercent(totalApy)}</div>
          )}
        </div>
        <div className="rounded-xl border border-border/70 bg-muted/30 p-4">
          <div className="text-xs text-muted-foreground">TVL</div>
          {isLoading ? (
            <Skeleton className="mt-1 h-7 w-24" />
          ) : (
            <div className="mt-1 text-2xl font-semibold tabular-nums">{formatDollar(tvlUsd, 2, true)}</div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button className="gap-1.5" onClick={() => setOpen(true)}>
          <Layers className="size-4" /> Stake jrDOLA
        </Button>
        <Button variant="outline" className="gap-1.5" asChild>
          <a href={JRDOLA_DOCS_URL} target="_blank" rel="noreferrer">
            Learn more <ArrowUpRight className="size-4" />
          </a>
        </Button>
      </div>

      <JrDolaModal open={open} onOpenChange={setOpen} />
    </Card>
  );
}

export function TokensTab() {
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Tokens at the heart of the Inverse Finance ecosystem
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <InvCard />
        <SDolaCard />
        <JrDolaCard />
      </div>
    </div>
  );
}
