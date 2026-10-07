"use client";

import Link from "next/link";
import { ArrowUpRight, ChevronRight, Layers } from "lucide-react";
import type { StakingKey, StakingPosition } from "@/hooks/use-staking-positions";
import { SectionTitle } from "@/components/dashboard/section-title";
import { formatDollar } from "@/lib/format";

const TOKENS: Record<StakingKey, { name: string; logo: string; href: string; external?: boolean }> = {
  sdola: {
    name: "sDOLA",
    logo: "https://www.inverse.finance/assets/sDOLAx128.png",
    href: "https://earn.inverse.finance",
    external: true,
  },
  jrdola: { name: "jrDOLA", logo: "https://www.inverse.finance/assets/jrDOLA.png", href: "/jrdola" },
  sinv: { name: "sINV", logo: "https://www.inverse.finance/assets/sINVx128.png", href: "/inv" },
};

const CARD_CLASS =
  "group block rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-[0_0_24px_-14px_var(--color-primary)]";

function StakingCard({ position: p }: { position: StakingPosition }) {
  const token = TOKENS[p.key];
  const body = (
    <>
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={token.logo}
          alt=""
          width={32}
          height={32}
          className="size-8 shrink-0 rounded-full bg-secondary object-contain ring-1 ring-border/60"
        />
        <span className="font-medium">{token.name}</span>
        {token.external ? (
          <ArrowUpRight className="ml-auto size-4 text-muted-foreground transition-colors group-hover:text-primary" />
        ) : (
          <ChevronRight className="ml-auto size-4 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary" />
        )}
      </div>
      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="text-xs text-muted-foreground">Value</div>
          <div className="text-xl font-semibold tabular-nums">{formatDollar(p.valueUsd, 2)}</div>
        </div>
        <div className="text-right">
          <div className="text-xs text-muted-foreground">Monthly yield</div>
          <div className="text-lg font-semibold tabular-nums text-success">
            {formatDollar(p.monthlyYieldUsd, 2)}
            <span className="text-sm font-medium">/mo</span>
          </div>
        </div>
      </div>
      {/* the value counts queued jrDOLA too, which /jrdola lists apart from the staked balance */}
      {p.queuedUsd >= 1 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Includes {formatDollar(p.queuedUsd, 2)} queued for withdrawal
        </p>
      )}
    </>
  );

  return token.external ? (
    <a href={token.href} target="_blank" rel="noreferrer" className={CARD_CLASS}>
      {body}
    </a>
  ) : (
    <Link href={token.href} className={CARD_CLASS}>
      {body}
    </Link>
  );
}

/** The wallet's sDOLA / jrDOLA / sINV holdings: what each is worth and earns per month. */
export function MyStaking({ positions }: { positions: StakingPosition[] }) {
  if (positions.length === 0) return null;

  return (
    <section className="space-y-4">
      <SectionTitle icon={Layers}>My Staking</SectionTitle>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {positions.map((p) => (
          <StakingCard key={p.key} position={p} />
        ))}
      </div>
    </section>
  );
}
