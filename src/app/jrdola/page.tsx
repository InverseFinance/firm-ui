import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink, Users } from "lucide-react";
import { JuniorTrancheContent } from "@/components/junior/junior-tranche-content";
import { JrDolaStakeCard } from "@/components/junior/jrdola-stake-card";

const JRDOLA_DOCS =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dola/jrdola";

export const metadata: Metadata = {
  title: "jrDOLA — the DOLA Junior Tranche | FiRM",
  description:
    "jrDOLA is the junior tranche of the DOLA savings system: a boosted yield in exchange for standing first in line to absorb bad debt. Stake and unstake here.",
  alternates: { canonical: "/jrdola" },
};

export default function JrDolaPage() {
  return (
    <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-10 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">Junior tranche</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">jrDOLA</h1>
        <p className="max-w-2xl text-muted-foreground">
          Earn a boosted yield for standing in the junior tranche, the first-loss layer of DOLA.
        </p>
      </section>

      {/* 3/2 split rather than 2/1 so the stake panel has room to breathe */}
      <div className="relative grid gap-6 lg:grid-cols-5">
        <div className="space-y-6 lg:col-span-3">
          <JuniorTrancheContent />

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={JRDOLA_DOCS}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              Learn more about jrDOLA <ExternalLink className="size-4" />
            </a>
            <Link
              href="/jrdola/stakers"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              See all stakers <Users className="size-4" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-2">
          <div className="lg:sticky lg:top-24">
            <JrDolaStakeCard />
          </div>
        </div>
      </div>
    </div>
  );
}
