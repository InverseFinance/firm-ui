"use client";

import Link from "next/link";
import { ArrowUpRight, Coins, ExternalLink, Repeat, ShieldCheck, Vote, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BuyInvPanel, TokenLogo, INV_LOGO } from "@/components/community/buy-inv-panel";
import { FirmInvPanel } from "@/components/inv/firm-inv-panel";
import { SInvPanel } from "@/components/inv/sinv-panel";
import { useInvStaking } from "@/hooks/use-inv-staking";
import { useMarkets } from "@/hooks/use-markets";
import { usePrices } from "@/hooks/use-rewards";
import { formatDollar, formatPercent } from "@/lib/format";

const MONOLITH_URL = "https://app.monolith.market/1/coin/0";
const SINV_URL = "https://www.inverse.finance/sINV";
const INV_DOCS = "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/inv";
const SINV_LOGO = "https://www.inverse.finance/assets/sINVx128.png";

function SectionCard({
  icon: Icon,
  title,
  blurb,
  children,
}: {
  icon: typeof Coins;
  title: string;
  blurb: string;
  children?: React.ReactNode;
}) {
  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-4.5" />
        </span>
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold">{title}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{blurb}</p>
        </div>
      </div>
      {children}
    </Card>
  );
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

export function InvView() {
  const prices = usePrices();
  const invPrice = prices["inverse-finance"] ?? 0;
  const sInv = useInvStaking();
  const { markets } = useMarkets();
  // the FiRM INV market is where INV is deposited to earn claimable DBR
  const invMarket = markets.find((m) => m.isInv);
  const dbrApr = (invMarket?.supplyApy ?? 0) + (invMarket?.extraApy ?? 0);

  return (
    <div className="space-y-6">
      {/* what INV is — mirrors the Community > Tokens card */}
      <Card className="space-y-5 p-6">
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
          INV is the governance token of the Inverse Finance DAO, which owns and steers FiRM. Holders shape
          the protocol through fully onchain governance and signal preferences on token-gated community polls.
        </p>

        <ul className="space-y-2.5 text-sm">
          <li className="flex items-start gap-2.5">
            <Vote className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>
              <span className="font-medium text-foreground">Governance &amp; voting</span>, vote on <b>onchain
              proposals</b> on the <Link href="https://inverse.finance/governance" className="text-primary hover:underline">
                Governance portal
              </Link> and weigh in on <b>offchain token-gated polls</b> in the{" "}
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
        </ul>

        <a
          href={INV_DOCS}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Learn more about INV <ExternalLink className="size-3" />
        </a>
      </Card>

      {/* 1 — buy */}
      <SectionCard
        icon={Wallet}
        title="Buy INV"
        blurb="Swap any supported token into INV in one transaction, routed by Enso. It lands straight in your wallet."
      >
        <BuyInvPanel />
      </SectionCard>

      {/* 2 — auto-compounding */}
      <SectionCard
        icon={Repeat}
        title="sINV - Auto-compounding rewards - Voting rights unvailable"
        blurb="Stake INV into sINV, a yield-bearing vault whose exchange rate rises as DBR revenue accrues. Rewards compound for you, with nothing to claim but you can't use your voting power while in sINV."
      >
        <div className="flex gap-2">
          <ApyStat label="sINV APY" value={formatPercent(sInv.apy)} loading={sInv.isLoading} />
          <ApyStat label="Projected APY" value={formatPercent(sInv.projectedApy)} loading={sInv.isLoading} />
          <ApyStat label="TVL" value={formatDollar(sInv.tvlUsd, 2, true)} loading={sInv.isLoading} />
        </div>
        <SInvPanel />
      </SectionCard>

      {/* 3 — claimable DBR */}
      <SectionCard
        icon={Coins}
        title="Staking INV on FiRM - Manually claimable DBR rewards - Voting rights kept"
        blurb="Deposit INV in the FiRM INV market to earn DBR you claim yourself, the advantage is you can keep voting rights this way."
      >
        <div className="flex gap-2">
          <ApyStat
            label="DBR rewards APY"
            value={dbrApr > 0 ? formatPercent(dbrApr) : "—"}
            loading={!invMarket}
          />
        </div>
        <FirmInvPanel market={invMarket} dbrApr={dbrApr} />

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" asChild>
            <Link href="/markets/INV">
              Full INV market page <ArrowUpRight className="size-4" />
            </Link>
          </Button>
        </div>
      </SectionCard>
    </div>
  );
}
