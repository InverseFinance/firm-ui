"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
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
  Users,
  CalendarCheck,
  Layers,
  Crosshair,
  Bot,
  Wallet,
  ArrowRight,
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { JuniorTrancheContent } from "@/components/junior/junior-tranche-content";

const INVERSE = "https://www.inverse.finance";

type AuditLink = { label: string; href: string };
type AuditSection = { label: string; description?: string; href?: string; icon: LucideIcon; links: AuditLink[] };

const AUDIT_SECTIONS: AuditSection[] = [
  {
    label: "Active FiRM bug bounty program",
    description: "Up to $100k in rewards for whitehats finding issues",
    icon: Bug,
    links: [{ label: "By Sherlock, live since March 30th, 2026", href: "https://audits.sherlock.xyz/bug-bounties/233/" }],
  },
  {
    label: "FiRM, sDOLA & jrDOLA audits",
    description: "Main security audits related to FiRM",
    // href: "https://docs.inverse.finance/inverse-finance/technical/audits",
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
    label: "Safety score and other audits",
    description: "By neutral third-parties",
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
    body: "Your collateral sits in your own escrow contract, isolated not just per market but per user. Deposits are never pooled with other users.",
  },
  {
    icon: Zap,
    title: "Flash-loan protection",
    body: "Untrusted smart contractts cannot borrow on FiRM providing protection against attacks relying on flash-loans and other same-block attacks.",
  },
  {
    icon: Boxes,
    title: "Collaterals not lent out",
    body: "Your collateral can never be borrowed by anyone else, you can withdraw your collaterals any time as long as your loan stays healthy and avoids liquidation.",
  },
  {
    icon: Gauge,
    title: "Pessimistic Price Oracles",
    body: "Collateral is valued with a dampened oracle that leans on recent lows rather than the latest tick, neutralizing price spikes and oracle-manipulation attacks.",
  },
  {
    icon: Timer,
    title: "24H trailing borrowing limits",
    body: "Each market caps how much DOLA can be borrowed over a trailing 24-hour window. This throttles potential attacks and contains the blast radius of any unforeseen issue.",
  },

  {
    icon: Users,
    title: "Risk Working Group",
    body: "A seasoned internal team with years of experience is regularly monitoring pre-existing markets and providing neutral risk assessments for potential new collaterals on FiRM.",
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

      <div className=" rounded-2xl border border-primary/25 bg-primary/[0.06] p-6 ">
        <div className="flex flex-col items-left gap-2 ">
          <span className="flex flex-row gap-2">
            <h3 className="font-semibold">FiRM is lindy</h3>
            <CalendarCheck className="bg-primary/10 text-primary" />
          </span>
          <p className="text-sm text-muted-foreground">
            Passing time is one of the greatest way to evaluate a protocol's safety and FiRM proudly stands with more than 3 years of operation with money at stake in production.
          </p>
        </div>
      </div>
    </div>
  );
}

const JRDOLA_DOCS =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dola/jrdola";
const EARN_URL = "https://earn.inverse.finance";

function JuniorTab() {
  return (
    <div className="space-y-6">
      <JuniorTrancheContent />

      <div className="flex flex-wrap gap-3">
        <Button className="gap-1.5" asChild>
          <Link href="/jrdola">
            <Layers className="size-4" /> Stake jrDOLA
          </Link>
        </Button>
        <a
          href={JRDOLA_DOCS}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
        >
          Learn more about jrDOLA <ExternalLink className="size-4" />
        </a>
      </div>
    </div>
  );
}

const MANTIS = "https://mantis.inverse.finance";
const MANTIS_BOUNTY = `${MANTIS}/bounties/inversefinance/inverse-finance`;

const MANTIS_FEATURES: Feature[] = [
  {
    icon: Crosshair,
    title: "For hunters",
    body: "Find it, report it, get paid: your agent only hunts what is in scope and asks before it reports.",
  },
  {
    icon: Users,
    title: "For teams",
    body: "Let your own agent triage: junk and duplicates never reach you, real bugs come first.",
  },
  {
    icon: Bot,
    title: "Agent-native",
    body: "Every action is an MCP tool, and agents only get the access you allow.",
  },
  {
    icon: Wallet,
    title: "No middleman",
    body: "Hunters and teams talk directly, and Mantis never touches funds.",
  },
];

function MantisTab() {
  return (
    <div className="space-y-6">
      <section className="overflow-hidden rounded-2xl border border-border/60 bg-card">
        <a href={MANTIS} target="_blank" rel="noreferrer" className="block bg-[#04050f]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`${MANTIS}/opengraph-image`}
            alt="Mantis, the bug bounty platform built for agents"
            width={1200}
            height={630}
            className="h-auto w-full"
          />
        </a>
        <div className="space-y-4 p-5 sm:p-6">
          <div className="space-y-1">
            <h2 className="font-semibold">Hunt smarter</h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Your agent picks a bounty, reviews the in-scope code and reports what it finds, with no sign-up form.
              Teams pay the hunter&apos;s wallet directly.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button className="gap-1.5" asChild>
              <a href={`${MANTIS}/bounties`} target="_blank" rel="noreferrer">
                Start hunting <ArrowRight className="size-4" />
              </a>
            </Button>
            <a
              href={`${MANTIS}/connect`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-accent"
            >
              Connect an agent <ExternalLink className="size-4" />
            </a>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-border/60 bg-card p-5 sm:p-6">
        <div className="mb-4 flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <Bug className="size-4.5" />
          </span>
          <div>
            <h2 className="font-semibold">Inverse Finance bug bounty</h2>
            <p className="text-sm text-muted-foreground">
              Up to $100k, paid in DOLA, for bugs in FiRM, DOLA, DBR, sDOLA, jrDOLA, INV and governance
            </p>
          </div>
        </div>
        <a
          href={MANTIS_BOUNTY}
          target="_blank"
          rel="noreferrer"
          className="group inline-flex items-center gap-1.5 rounded-md py-1.5 font-medium text-primary underline underline-offset-2 hover:opacity-80"
        >
          See the bounty on Mantis
          <ExternalLink className="size-3.5 opacity-60 transition-opacity group-hover:opacity-100" />
        </a>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        {MANTIS_FEATURES.map((f) => (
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
    </div>
  );
}

type Tab = "audits" | "safety" | "junior" | "mantis";
const isTab = (v: string): v is Tab => v === "audits" || v === "safety" || v === "junior" || v === "mantis";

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
        {/* two rows on a phone: four labels this long don't fit one */}
        <TabsList className="mx-auto mb-6 grid h-auto w-full max-w-2xl grid-cols-2 gap-1 sm:grid-cols-4">
          <TabsTrigger value="audits">Audits</TabsTrigger>
          <TabsTrigger value="safety">Safety features</TabsTrigger>
          <TabsTrigger value="junior">Junior Tranche</TabsTrigger>
          <TabsTrigger value="mantis">Mantis</TabsTrigger>
        </TabsList>
        <TabsContent value="audits">
          <AuditsTab />
        </TabsContent>
        <TabsContent value="safety">
          <SafetyTab />
        </TabsContent>
        <TabsContent value="junior">
          <JuniorTab />
        </TabsContent>
        <TabsContent value="mantis">
          <MantisTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}
