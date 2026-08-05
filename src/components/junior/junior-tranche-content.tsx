// Junior Tranche explainer — shared by the /security#junior tab and the
// /jrdola page so both always describe jrDOLA the same way.
import { AlertTriangle, BadgeCheck, Coins, Layers, TrendingUp, type LucideIcon } from "lucide-react";

type Feature = { icon: LucideIcon; title: string; body: string };

const JUNIOR_FEATURES: Feature[] = [
  {
    icon: Layers,
    title: "First-loss layer for DOLA",
    body: "jrDOLA is the junior tranche of the DOLA savings system. It stands first in line to absorb any bad debt, shielding senior sDOLA holders and reinforcing DOLA's stability.",
  },
  {
    icon: TrendingUp,
    title: "Boosted, real yield",
    body: "In exchange for taking on that first-loss risk, jrDOLA depositors earn an additional yield on top of the underlying sDOLA APY.",
  },
  {
    icon: Coins,
    title: "Yield-bearing vault",
    body: "jrDOLA is yield-bearing vault whose exchange rate rises as revenue accrues but conntrary to sDOLA it has a withdrawal queue.",
  },
  {
    icon: BadgeCheck,
    title: "Audited before launch",
    body: "The Junior Tranche contracts were audited and contest-reviewed by Sherlock in 2025, see the reports in the Security page.",
  },
];

export function JuniorTrancheContent() {
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
        <div className="mb-2 flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Layers className="size-4.5" />
          </span>
          <h2 className="font-semibold">Junior Tranche &amp; jrDOLA</h2>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          The Junior Tranche adds a dedicated risk-absorbing layer by
          concentrating first-loss risk into jrDOLA, it makes senior sDOLA safer and DOLA more resilient while
          rewarding junior depositors with a higher yield for the risk they take on.
        </p>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        {JUNIOR_FEATURES.map((f) => (
          <div key={f.title} className="flex gap-3 rounded-2xl border border-border/60 bg-card p-5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <f.icon className="size-5" />
            </span>
            <div className="space-y-1">
              <h3 className="font-semibold">{f.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{f.body}</p>
            </div>
          </div>
        ))}
      </div>

      {/* risk callout */}
      <div className="rounded-2xl border border-warning/30 bg-warning/[0.06] p-6">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warning" />
          <div className="space-y-1">
            <h3 className="font-semibold">Junior means first-loss</h3>
            <p className="text-sm text-muted-foreground">
              jrDOLA is designed to absorb losses <span className="font-medium text-foreground">before</span> sDOLA.
              The boosted yield comes with higher risk and a withdrawal queue, make sure you understand the mechanism before depositing.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
