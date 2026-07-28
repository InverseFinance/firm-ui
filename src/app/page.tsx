import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowRight,
  BookOpen,
  Boxes,
  Coins,
  Gauge,
  Percent,
  ShieldCheck,
  Sparkles,
  Lock,
  Users,
  HandCoins,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FirmLogo } from "@/components/brand/firm-logo";
import { HeroCoins } from "@/components/landing/hero-coins";
import { LandingStats } from "@/components/landing/landing-stats";
import { FixedVsVariable } from "@/components/landing/fixed-vs-variable";

const DOCS_URL =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/firm#navigate-firm-documentation";

export const metadata: Metadata = {
  title: "FiRM — Borrow DOLA at a Fixed Rate | Inverse Finance",
  description:
    "FiRM is an isolated, safety-first DeFi lending protocol by Inverse Finance. Deposit collateral, hold DBR to lock a fixed borrow rate on the DOLA stablecoin, loop for leverage, and earn real yield with sDOLA.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "FiRM — Borrow DOLA at a Fixed Rate",
    description:
      "Isolated, safety-first DeFi lending by Inverse Finance. Fixed-rate borrowing with DBR, leverage looping, and sDOLA real yield.",
    url: "/",
  },
};

const FEATURES = [
  {
    icon: Percent,
    title: "Fixed borrow rate without interests",
    body: "Hold DBR (DOLA Borrowing Right) to lock your rate for as long as you like, no variable-rate surprises and no interests that keeps increasing your debt.",
  },
  {
    icon: Gauge,
    title: "One-click leverage",
    body: "Loop yield-bearing collateral up to ~10× in a single transaction to amplify your strategy.",
  },
  {
    icon: Sparkles,
    title: "Keep Rewards, Points and more",
    body: "When using FiRM the borrower keeps any reward, yield, point and even governance rights if any of the collateral thanks to the Personal Escrow.",
  },
  {
    icon: ShieldCheck,
    title: "Safety-first & audited",
    body: "Flash-loan attack protection, pessimistic price oracles, daily borrow limits and multiple independent audits keep the protocol resilient.",
  },
  {
    icon: Boxes,
    title: "Isolated markets & positions",
    body: "Every position lives in its own personal collateral escrow and collaterals are never lent out.",
  },
  {
    icon: Users,
    title: "Fully on-chain DAO",
    body: "FiRM is governed by INV holders. Transparent, permissionless, and owned by its community.",
  },
];

const STEPS = [
  {
    icon: Coins,
    title: "Deposit collateral",
    body: "Supply ETH, LSTs, LP tokens and more into an isolated market, your collateral stays in your own escrow.",
  },
  {
    icon: Lock,
    title: "Hold DBR to fix your rate",
    body: "DBR is your fixed-rate fuel: one DBR lets you borrow one DOLA for one year. Top up to extend your loan.",
  },
  {
    icon: HandCoins,
    title: "Borrow DOLA",
    body: "Mint the DOLA stablecoin against your collateral and repay on your own terms, any time.",
  },
];

const TOKENS = [
  {
    src: "/tokens/dola.png",
    name: "DOLA",
    tag: "The stablecoin you borrow",
    body: "A decentralized, debt-backed stablecoin that stays close to $1, the asset you mint when you borrow on FiRM.",
  },
  {
    src: "/tokens/dbr.png",
    name: "DBR",
    tag: "Your fixed-rate fuel",
    body: "The DOLA Borrowing Right. Holding DBR fixes your borrow rate; one DBR funds one DOLA of debt for one year.",
  },
  {
    src: "/tokens/inv.jpeg",
    name: "INV",
    tag: "Governance & ownership",
    body: "The governance token of Inverse Finance. INV holders steer the DAO, vote on markets, and secure the protocol.",
  },
];

const FAQ = [
  {
    q: "What is FiRM?",
    a: "FiRM is a fixed-rate lending protocol by Inverse Finance where you deposit collateral and borrow the DOLA stablecoin. Holding DBR lets you lock a fixed borrow rate instead of paying a variable one.",
  },
  {
    q: "What is DBR?",
    a: "DBR (DOLA Borrowing Right) is the token that powers fixed-rate borrowing on FiRM. One DBR allows you to borrow one DOLA for one year; your rate is fixed for as long as you hold enough DBR.",
  },
  {
    q: "Is FiRM safe?",
    a: "FiRM uses isolated markets with personal collateral escrows, pessimistic price oracles, daily borrowing limits and flash-loan protection, and has been reviewed by multiple independent security audits.",
  },
];

export default function LandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: "Inverse Finance",
        url: "https://www.inverse.finance",
        sameAs: ["https://x.com/InverseFinance", "https://discord.gg/YpYJC7R5nv", "https://docs.inverse.finance"],
      },
      {
        "@type": "WebApplication",
        name: "FiRM",
        applicationCategory: "FinanceApplication",
        operatingSystem: "Web",
        description:
          "FiRM is an isolated, safety-first DeFi lending protocol by Inverse Finance for fixed-rate borrowing of the DOLA stablecoin.",
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* ───────────────────────── Hero ───────────────────────── */}
      <section className="relative overflow-x-clip">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-40 left-1/2 h-[36rem] w-[60rem] max-w-full -translate-x-1/2 rounded-full bg-primary/15 blur-3xl"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-primary/40 to-transparent"
        />

        <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 pb-10 pt-14 sm:px-6 lg:grid-cols-2 lg:pb-16 lg:pt-24">
          <div className="relative z-10 text-center lg:text-left">
            {/* <div className="mb-6 flex justify-center lg:justify-start">
              <span className="inline-flex items-center gap-2 rounded-full border border-border/60 bg-card/60 px-3 py-1 text-xs font-medium text-muted-foreground backdrop-blur">
                <span className="size-1.5 rounded-full bg-primary" />
                A product of the Inverse Finance DAO
              </span>
            </div> */}

            {/* <div className="mb-5 flex justify-center lg:justify-start">
              <FirmLogo height={44} />
            </div> */}

            <h1 className="text-balance text-4xl font-semibold tracking-tight sm:text-5xl lg:text-6xl">
              Borrow <span className="text-primary">DOLA</span> at a{" "}
              <span className="bg-gradient-to-r from-primary to-[color-mix(in_oklab,var(--color-primary)_55%,white)] bg-clip-text text-transparent">
                fixed rate
              </span>
            </h1>

            <p className="mx-auto mt-5 max-w-xl text-pretty text-muted-foreground sm:text-lg lg:mx-0">
              FiRM is an isolated, safety-first lending protocol. Deposit collateral, hold DBR to fix your
              borrow rate, and manage your loan on your terms.
            </p>

            <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row lg:justify-start">
              <Button asChild size="lg" className="w-full gap-1.5 sm:w-auto">
                <Link href="/markets">
                  Launch app <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="w-full gap-1.5 sm:w-auto">
                <a href={DOCS_URL} target="_blank" rel="noreferrer">
                  <BookOpen className="size-4" /> Read the docs
                </a>
              </Button>
            </div>
          </div>

          {/* 3D coins */}
          <div className="relative h-[320px] sm:h-[420px] lg:h-[560px]">
            <div
              aria-hidden
              className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary/20 blur-3xl"
            />
            <HeroCoins className="pointer-events-none absolute -inset-16 lg:py-[100px]" />
          </div>
        </div>

        <div className="relative z-10 mx-auto max-w-7xl px-4 pb-14 sm:px-6">
          <LandingStats />
        </div>
      </section>

      {/* ───────────────────────── Features ───────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Built for smart borrowers and loopers</h2>
          <p className="mt-3 text-muted-foreground">
            Everything you need to borrow predictably and stay in control of your position.
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <div
              key={title}
              className="group rounded-2xl border border-border/60 bg-card p-6 transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-[0_0_40px_-20px_var(--color-primary)]"
            >
              <span className="mb-4 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Icon className="size-5" />
              </span>
              <h3 className="font-semibold">{title}</h3>
              <p className="mt-2 text-sm text-muted-foreground">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ───────────────────────── Fixed vs variable (3D) ───────────────────────── */}
      <FixedVsVariable />

      {/* ───────────────────────── How it works ───────────────────────── */}
      <section className="relative overflow-hidden border-y border-border/60 bg-card/40">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">How it works</h2>
            <p className="mt-3 text-muted-foreground">Three steps from collateral to a fixed-rate loan.</p>
          </div>

          <ol className="mt-12 grid gap-4 md:grid-cols-3">
            {STEPS.map(({ icon: Icon, title, body }, i) => (
              <li key={title} className="relative rounded-2xl border border-border/60 bg-background/60 p-6">
                <div className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Icon className="size-5" />
                  </span>
                  <span className="text-sm font-semibold tabular-nums text-muted-foreground">
                    Step {i + 1}
                  </span>
                </div>
                <h3 className="mt-4 font-semibold">{title}</h3>
                <p className="mt-2 text-sm text-muted-foreground">{body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ───────────────────────── Tokens ───────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-2xl text-center">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">The tokens that power FiRM</h2>
          <p className="mt-3 text-muted-foreground">A focused three-token system: borrow, fix, and govern.</p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-3">
          {TOKENS.map((t) => (
            <div
              key={t.name}
              className="flex flex-col items-center rounded-2xl border border-border/60 bg-card p-7 text-center transition-colors hover:border-primary/30"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={t.src}
                alt={`${t.name} token logo`}
                width={72}
                height={72}
                className="h-[72px] w-[72px] rounded-full shadow-[0_8px_30px_-10px_var(--color-primary)]"
                loading="lazy"
              />
              <h3 className="mt-4 text-lg font-semibold">{t.name}</h3>
              <p className="text-xs font-medium uppercase tracking-wide text-primary">{t.tag}</p>
              <p className="mt-3 text-sm text-muted-foreground">{t.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ───────────────────────── Final CTA ───────────────────────── */}
      <section className="mx-auto max-w-7xl px-4 pb-20 sm:px-6">
        <div className="relative overflow-hidden rounded-3xl border border-primary/30 bg-gradient-to-br from-primary/[0.12] to-transparent px-6 py-14 text-center shadow-[0_0_60px_-30px_var(--color-primary)]">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 left-1/2 h-64 w-[40rem] max-w-full -translate-x-1/2 rounded-full bg-primary/20 blur-3xl"
          />
          <h2 className="relative text-3xl font-semibold tracking-tight sm:text-4xl">
            Ready to borrow at a fixed rate?
          </h2>
          <p className="relative mx-auto mt-3 max-w-lg text-muted-foreground">
            Explore the markets, check your borrowing credits, and open a position in minutes.
          </p>
          <div className="relative mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
            <Button asChild size="lg" className="w-full gap-1.5 sm:w-auto">
              <Link href="/markets">
                Explore markets <ArrowRight className="size-4" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg" className="w-full sm:w-auto">
              <Link href="/my-credits">Borrowing credits</Link>
            </Button>
          </div>
        </div>
      </section>
    </>
  );
}
