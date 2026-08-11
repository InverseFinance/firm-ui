import type { Metadata } from "next";
import { InvView } from "@/components/inv/inv-view";

export const metadata: Metadata = {
  title: "INV — the Inverse Finance governance token | FiRM",
  description:
    "Buy INV, stake it into sINV for auto-compounding rewards, or deposit it in FiRM to earn claimable DBR.",
  alternates: { canonical: "/inv" },
};

export default function InvPage() {
  return (
    <div className="relative mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-12">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-10 space-y-3">
        <p className="text-sm font-semibold uppercase tracking-widest text-primary">Governance token</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">INV</h1>
        <p className="max-w-2xl text-muted-foreground">
          Own a share of the DAO that steers FiRM, and put it to work three different ways.
        </p>
      </section>

      <section className="relative">
        <InvView />
      </section>
    </div>
  );
}
