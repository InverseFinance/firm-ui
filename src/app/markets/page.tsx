import type { Metadata } from "next";
import { ProtocolStats } from "@/components/markets/protocol-stats";
import { JrDolaBanner } from "@/components/markets/jrdola-banner";
import { MarketsExplorer } from "@/components/markets/markets-explorer";
import { ErrorBoundary } from "@/components/layout/error-boundary";

export const metadata: Metadata = {
  title: "Markets — Borrow DOLA at a fixed rate | FiRM",
  description:
    "Browse FiRM markets: deposit collateral, hold DBR to fix your borrow rate, and borrow the DOLA stablecoin. Isolated, safety-first lending by Inverse Finance.",
  alternates: { canonical: "/markets" },
};

export default function MarketsPage() {
  return (
    <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-10 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">
          FiRM — Fixed-Rate Market
        </p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-5xl">
          Borrow <span className="text-primary">DOLA</span> at a{" "}
          <span className="bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--color-primary)_55%,white)] bg-clip-text text-transparent">
            fixed rate
          </span>
        </h1>
        <p className="max-w-3xl text-muted-foreground sm:text-lg">
          FiRM is an isolated, safety-first lending protocol. Deposit collateral, hold DBR to fix your
          borrow rate, and manage your loan on your terms, no variable-rate surprises.
        </p>
      </section>

      {/* each section fails on its own instead of taking the page down */}
      <section className="relative mb-4">
        <ErrorBoundary name="jrDOLA banner" variant="hidden">
          <JrDolaBanner />
        </ErrorBoundary>
      </section>

      <section className="mb-8">
        <ErrorBoundary name="Protocol stats" variant="inline">
          <ProtocolStats />
        </ErrorBoundary>
      </section>

      <section>
        <ErrorBoundary name="Markets">
          <MarketsExplorer />
        </ErrorBoundary>
      </section>
    </div>
  );
}
