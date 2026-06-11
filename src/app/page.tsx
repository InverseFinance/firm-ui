import { ProtocolStats } from "@/components/markets/protocol-stats";
import { MarketsExplorer } from "@/components/markets/markets-explorer";

export default function HomePage() {
  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10">
      <section className="mb-8 space-y-3">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Borrow <span className="text-primary">DOLA</span> at a fixed rate
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          FiRM is an isolated, safety-first lending market. Deposit collateral, hold DBR to fix your
          borrow rate, and manage your loan on your terms — no variable-rate surprises.
        </p>
      </section>

      <section className="mb-8">
        <ProtocolStats />
      </section>

      <section>
        <h2 className="mb-4 text-xl font-semibold">Markets</h2>
        <MarketsExplorer />
      </section>
    </div>
  );
}
