"use client";

import { useAccount } from "wagmi";
import { DbrOverview } from "@/components/dashboard/dbr-overview";
import { DbrExplainer } from "@/components/dashboard/dbr-explainer";
import { DbrCalculator } from "@/components/dashboard/dbr-calculator";
import { BuyDbrCard } from "@/components/dashboard/buy-dbr-card";
import { ErrorBoundary } from "@/components/layout/error-boundary";

export default function DashboardPage() {
  const { isConnected } = useAccount();

  return (
    <div className="relative mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-12">
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-8 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">Borrowing Credits</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Manage your <span className="text-primary">DBR</span>
        </h1>
        <p className="max-w-2xl text-muted-foreground sm:text-lg">
          DBR (DOLA Borrowing Rights) is how FiRM fixes your borrow rate, you can see it as tokenized borrowing credits for DOLA. Track your runway, understand the
          mechanics, and top up your DBR with any token.
        </p>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {isConnected && (
            <ErrorBoundary name="Your DBR position">
              <DbrOverview />
            </ErrorBoundary>
          )}
          <ErrorBoundary name="What is DBR?">
            <DbrExplainer />
          </ErrorBoundary>
          <ErrorBoundary name="DBR calculators">
            <DbrCalculator />
          </ErrorBoundary>
        </div>
        <div className="lg:col-span-1">
          <div className="lg:sticky lg:top-24">
            <ErrorBoundary name="Get DBR">
              <BuyDbrCard />
            </ErrorBoundary>
          </div>
        </div>
      </div>
    </div>
  );
}
