"use client";

import { useEffect, useState } from "react";
import {
  ExternalLink,
  FileText,
  Bug,
  BadgeCheck,
  ShieldCheck,
  Lock,
  Boxes,
  Gauge,
  Timer,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const INVERSE = "https://www.inverse.finance";
const SECURITY_BLOG =
  "https://www.inverse.finance/blog/posts/en-US/an-in-depth-analysis-of-the-security-design-of-firm";

type AuditLink = { label: string; href: string };
type AuditSection = { label: string; description?: string; href?: string; icon: LucideIcon; links: AuditLink[] };

const AUDIT_SECTIONS: AuditSection[] = [
  {
    label: "FiRM, sDOLA & jrDOLA audits",
    description: "Go to the audits documentation page",
    href: "https://docs.inverse.finance/inverse-finance/technical/audits",
    icon: FileText,
    links: [
      { label: "Junior Tranches contest, by Sherlock, Nov 14th, 2025", href: `${INVERSE}/audits/junior-sherlock-contest.pdf` },
      { label: "Junior Tranches audit, by Sherlock, Oct 16th, 2025", href: `${INVERSE}/audits/junior-sherlock-audit.pdf` },
      { label: "sDOLA, by yAudit, Jan 23th, 2024", href: `${INVERSE}/audits/sDOLA-yAudit.pdf` },
      { label: "Firm, by Nomoi, May 11th, 2023", href: `${INVERSE}/audits/firm-nomoi.pdf` },
      { label: "Firm, by Code4rena, December 20th, 2022", href: "https://code4rena.com/reports/2022-10-inverse/" },
    ],
  },
  {
    label: "FiRM bug bounty programs",
    icon: Bug,
    links: [{ label: "By Sherlock, live since March 30th, 2026", href: "https://audits.sherlock.xyz/bug-bounties/233/" }],
  },
  {
    label: "Safety score and other audits",
    icon: BadgeCheck,
    links: [
      { label: "DefiSafety score: 87% (Oct 23th, 2023)", href: "https://defisafety.com/app/pqrs/567" },
      { label: "DefiSafety score: 87% (Feb 27th, 2023)", href: "https://defisafety.com/app/pqrs/199" },
      { label: "Peckshield and Defimoon", href: "https://docs.inverse.finance/inverse-finance/technical/audits" },
    ],
  },
];

type Feature = { icon: LucideIcon; title: string; body: string };

const FEATURES: Feature[] = [
  {
    icon: Lock,
    title: "Personal Collateral Escrows",
    body: "Your collateral sits in your own escrow contract — isolated not just per market but per user. Deposits are never pooled, so another user's position or a problem in another market can't touch your funds.",
  },
  {
    icon: Boxes,
    title: "Isolated markets",
    body: "Every market stands on its own. Your collateral can never be borrowed by anyone else, and the risk from one collateral type never spreads to the others.",
  },
  {
    icon: Gauge,
    title: "Pessimistic Price Oracles",
    body: "Collateral is valued with a dampened oracle that leans on recent lows rather than the latest tick, neutralizing price spikes and oracle-manipulation attacks.",
  },
  {
    icon: Timer,
    title: "Daily borrowing limits",
    body: "Each market caps how much DOLA can be borrowed per day. This throttles potential attacks and contains the blast radius of any unforeseen issue.",
  },
  {
    icon: Zap,
    title: "Flash-loan protection",
    body: "Borrowing and liquidation paths are guarded against same-block, flash-loan-driven price manipulation.",
  },
  {
    icon: ShieldCheck,
    title: "Fixed rate, no surprises",
    body: "Interest is pre-paid with DBR, so there are no variable-rate spikes silently pushing healthy positions toward liquidation.",
  },
];

function AuditsTab() {
  return (
    <div className="space-y-6">
      {AUDIT_SECTIONS.map((section) => {
        const Icon = section.icon;
        return (
          <section key={section.label} className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
            <div className="mb-4 flex items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Icon className="size-4.5" />
              </span>
              <div>
                <h2 className="font-semibold">{section.label}</h2>
                {section.href ? (
                  <a
                    href={section.href}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-sm text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    {section.description}
                    <ExternalLink className="size-3" />
                  </a>
                ) : (
                  section.description && <p className="text-sm text-muted-foreground">{section.description}</p>
                )}
              </div>
            </div>
            <ul className="space-y-1">
              {section.links.map((link) => (
                <li key={link.label}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noreferrer"
                    className="group inline-flex items-center gap-1.5 rounded-md py-1.5 font-medium text-primary underline underline-offset-2 hover:opacity-80"
                  >
                    {link.label}
                    <ExternalLink className="size-3.5 opacity-60 transition-opacity group-hover:opacity-100" />
                  </a>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function SafetyTab() {
  return (
    <div className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2">
        {FEATURES.map((f) => (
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

      <div className="flex flex-col items-center gap-4 rounded-2xl border border-primary/25 bg-primary/[0.06] p-6 text-center sm:flex-row sm:justify-between sm:text-left">
        <div>
          <h3 className="font-semibold">Built safety-first — and independently verified.</h3>
          <p className="text-sm text-muted-foreground">
            FiRM scores 87% on DefiSafety and has been audited by Code4rena, Nomoi and Sherlock.
          </p>
        </div>
        <a
          href={SECURITY_BLOG}
          target="_blank"
          rel="noreferrer"
          className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
        >
          Read the security deep-dive <ExternalLink className="size-4" />
        </a>
      </div>
    </div>
  );
}

type Tab = "audits" | "safety";
const isTab = (v: string): v is Tab => v === "audits" || v === "safety";

export function SecurityView() {
  const [tab, setTab] = useState<Tab>("audits");

  // hash-addressable tabs (/security#safety)
  useEffect(() => {
    const fromHash = () => {
      const h = window.location.hash.replace("#", "");
      if (isTab(h)) setTab(h);
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);

  const selectTab = (v: string) => {
    if (!isTab(v)) return;
    setTab(v);
    window.history.replaceState(null, "", `#${v}`);
  };

  return (
    <div className="relative mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-20 mx-auto h-72 max-w-2xl rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative mb-8 text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Security</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          FiRM is designed to be safety-first. Explore its built-in safety features and the third-party audits that
          back them.
        </p>
      </div>

      <Tabs value={tab} onValueChange={selectTab} className="relative">
        <TabsList className="mx-auto mb-6 grid w-full max-w-sm grid-cols-2">
          <TabsTrigger value="audits">Audits</TabsTrigger>
          <TabsTrigger value="safety">Safety features</TabsTrigger>
        </TabsList>
        <TabsContent value="audits">
          <AuditsTab />
        </TabsContent>
        <TabsContent value="safety">
          <SafetyTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
