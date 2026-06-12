"use client";

// FAQ ported from the legacy FirmFAQ (components/F2/Infos/FirmFAQ.tsx).
import { useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  CircleDollarSign,
  Coins,
  ExternalLink,
  HandCoins,
  MessageCircle,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  TrendingDown,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";

const DBR_BUY_LINK =
  "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0xAD038Eb671c44b853887A7E32528FaB35dC5D710";

function A({ href, children }: { href: string; children: React.ReactNode }) {
  const external = href.startsWith("http");
  if (!external) {
    return (
      <Link
        href={href}
        className="mr-5 inline-block font-medium text-primary underline underline-offset-2 hover:opacity-80"
      >
        {children}
      </Link>
    );
  }
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mr-5 inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2 hover:opacity-80"
    >
      {children}
      <ExternalLink className="size-3" />
    </a>
  );
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="leading-relaxed text-muted-foreground">{children}</p>;
}

function B({ children }: { children: React.ReactNode }) {
  return <b className="font-semibold text-foreground">{children}</b>;
}

function Video({ src, title }: { src: string; title: string }) {
  return (
    <iframe
      className="mt-2 aspect-video w-full max-w-lg rounded-xl border border-border/60"
      src={src}
      title={title}
      loading="lazy"
      allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
      allowFullScreen
    />
  );
}

type FaqEntry = { title: string; icon: LucideIcon; body: React.ReactNode };
type FaqSection = { label: string; items: FaqEntry[] };

const SECTIONS: FaqSection[] = [
  {
    label: "The Protocol",
    items: [
      {
        title: "What is FiRM?",
        icon: Sparkles,
        body: (
          <>
            <P>
              <B>FiRM</B> is a <B>Fixed-Rate Market</B> for borrowing DOLA using DBR tokens, focused
              on <B>simplicity and safety</B>.
            </P>
            <P>All markets are isolated and collaterals cannot be borrowed by others.</P>
          </>
        ),
      },
      {
        title: "How safe is FiRM and is it audited?",
        icon: ShieldCheck,
        body: (
          <>
            <P>
              <B>FiRM</B> has a <B>high score of 87% on DefiSafety</B> and has{" "}
              <B>several unique safety features</B>.
            </P>
            <P>
              <B>Personal Collateral Escrows</B> ensure that deposits are not only{" "}
              <B>isolated per collateral but also per user</B>.
            </P>
            <P>
              Other safety features: <B>flash loan protection</B>, <B>daily borrowing limits</B> and{" "}
              <B>Pessimistic Price Oracles</B>.
            </P>
            <P>
              <B>Audited by Code4arena and Nomoi.</B>
            </P>
            <A href="https://docs.inverse.finance/inverse-finance/technical/audits">Docs: Audits</A>
          </>
        ),
      },
    ],
  },
  {
    label: "DBR — your borrowing rights",
    items: [
      {
        title: "What is DBR?",
        icon: Zap,
        body: (
          <>
            <P>
              <B>DBR are borrowing credits</B> you can buy and sell at a market price,{" "}
              <B>they are consumed at a constant rate according to your loan size</B> if any.
            </P>
            <P>
              DBR stands for <B>DOLA Borrowing Rights</B> — in technical terms it&apos;s an ERC20
              token, used as tokenized interest.
            </P>
            <P>
              <B>One DBR gives the right to borrow one DOLA for one year</B> (or 2 DOLA for 6 months
              etc), assuming you have deposited enough collateral.
            </P>
            <P>
              Thanks to this system you can get a fixed rate, borrow now or later, or resell the DBR
              at a profit if its market price increased.
            </P>
            <A href="https://www.inverse.finance/transparency/dbr">Transparency page</A>
            <A href="https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dbr">
              Docs: DBR
            </A>
            <Video src="https://www.youtube.com/embed/KcVz1l4VXrM" title="DBR explainer" />
          </>
        ),
      },
      {
        title: "Is DBR an ERC20 token?",
        icon: Coins,
        body: (
          <P>
            Yes, but not a standard one: your DBR wallet balance will decrease over time when you
            have an open loan position.
          </P>
        ),
      },
      {
        title: "How can I get DBR tokens?",
        icon: ShoppingCart,
        body: (
          <>
            <P>
              There are multiple ways to get DBR: by simply buying it on DEXes, by staking INV and
              getting DBR rewards, by buying it from DBR auctions, or via the auto-buy DBR feature
              when borrowing.
            </P>
            <A href={DBR_BUY_LINK}>Buy DBR via an aggregator</A>
            <A href="https://www.inverse.finance/dbr/auction">Buy DBR via auction</A>
          </>
        ),
      },
      {
        title: "Do I need to stake DBR?",
        icon: HandCoins,
        body: (
          <P>
            No — DBRs should stay in your wallet to pay the fee when you have a loan. Your DBR
            wallet balance will decrease only if you have a DOLA loan in FiRM.
          </P>
        ),
      },
      {
        title: "Why does my DBR balance decrease?",
        icon: TrendingDown,
        body: (
          <P>
            DBRs are &quot;spent&quot; over time when you have a loan — the rate depends on your
            amount of debt. If you don&apos;t have a loan the balance does not decrease.
          </P>
        ),
      },
      {
        title: "What happens if I run out of DBRs?",
        icon: AlertTriangle,
        body: (
          <>
            <P>
              In case of a <B>DBR deficit</B> and an active loan, your{" "}
              <B>DBR balance can be force recharged</B> by someone through a <B>costly</B> process
              called replenishment, which uses a <B>premium price for DBR</B>.
            </P>
            <P>
              <B>This cost is added to your debt</B>, which can result in <B>liquidations</B> if not
              taken care of.
            </P>
            <P>
              <B>Tip</B>: keep an eye on your <B>DBR depletion date</B>{" "}
              (shown on the markets page) and add it to your calendar so you don&apos;t forget to
              buy DBRs before that date.
            </P>
            <A href="https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dbr">
              Docs: Recharging &amp; Liquidations
            </A>
          </>
        ),
      },
    ],
  },
  {
    label: "DOLA",
    items: [
      {
        title: "What is DOLA?",
        icon: CircleDollarSign,
        body: (
          <>
            <P>
              DOLA is a <B>debt-backed stablecoin</B> soft-pegged to the US Dollar, ensuring minimal
              volatility and a value close to $1. Contrary to algorithmic stablecoins, DOLA&apos;s
              value is <B>backed by retractable debt</B>.
            </P>
            <A href="https://www.inverse.finance/sdola">Stake DOLA</A>
            <A href="https://www.inverse.finance/transparency/dola">Transparency page</A>
            <A href="https://www.inverse.finance/transparency/bad-debts">DOLA bad debt</A>
            <A href="https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dola">
              Docs: DOLA
            </A>
            <Video src="https://www.youtube.com/embed/OiOL0xaRdug" title="DOLA explainer" />
          </>
        ),
      },
    ],
  },
];

function FaqItem({
  entry,
  open,
  onToggle,
}: {
  entry: FaqEntry;
  open: boolean;
  onToggle: () => void;
}) {
  const Icon = entry.icon;
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border bg-card transition-colors",
        open ? "border-primary/40 shadow-[0_0_24px_-12px_var(--color-primary)]" : "border-border/60 hover:border-primary/25",
      )}
    >
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-4 px-5 py-4 text-left"
        aria-expanded={open}
      >
        <span
          className={cn(
            "flex size-9 shrink-0 items-center justify-center rounded-xl transition-colors",
            open ? "bg-primary text-primary-foreground" : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="size-4.5" />
        </span>
        <span className="flex-1 font-medium">{entry.title}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-muted-foreground transition-transform duration-300",
            open && "rotate-180 text-primary",
          )}
        />
      </button>
      <div
        className={cn(
          "grid transition-[grid-template-rows] duration-300 ease-out",
          open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="space-y-3 px-5 pb-5 pl-[4.5rem]">{entry.body}</div>
        </div>
      </div>
    </div>
  );
}

export default function FaqPage() {
  const [openKey, setOpenKey] = useState<string | null>(SECTIONS[0].items[0].title);
  return (
    <div className="relative mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-20 mx-auto h-72 max-w-2xl rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative mb-10 text-center">
        <p className="mb-2 text-sm font-semibold uppercase tracking-widest text-primary">FAQ</p>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Frequently Asked Questions
        </h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Everything you need to know about FiRM, fixed rates with DBR, and the DOLA stablecoin.
        </p>
      </div>

      <div className="relative space-y-8">
        {SECTIONS.map((section) => (
          <section key={section.label}>
            <h2 className="mb-3 px-1 text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              {section.label}
            </h2>
            <div className="space-y-3">
              {section.items.map((entry) => (
                <FaqItem
                  key={entry.title}
                  entry={entry}
                  open={openKey === entry.title}
                  onToggle={() => setOpenKey(openKey === entry.title ? null : entry.title)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="relative mt-10 flex flex-col items-center gap-4 rounded-2xl border border-primary/25 bg-primary/[0.06] p-6 text-center sm:flex-row sm:justify-between sm:text-left">
        <div>
          <h3 className="font-semibold">Still have questions?</h3>
          <p className="text-sm text-muted-foreground">
            The docs cover everything in depth, and the community is happy to help.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <a
            href="https://docs.inverse.finance"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            <BookOpen className="size-4" /> Read the docs
          </a>
          <a
            href="https://discord.gg/YpYJC7R5nv"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-2 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium transition-colors hover:border-primary/40"
          >
            <MessageCircle className="size-4" /> Join Discord
          </a>
        </div>
      </div>
    </div>
  );
}
