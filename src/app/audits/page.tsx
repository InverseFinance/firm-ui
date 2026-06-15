// Audits page — texts & links ported from the legacy pages/audits.tsx.
// PDFs are served from inverse.finance (no local copies in the standalone).
import type { Metadata } from "next";
import { ExternalLink, FileText, ShieldCheck, Bug, BadgeCheck } from "lucide-react";

export const metadata: Metadata = {
  title: "Audits — FiRM by Inverse Finance",
  description: "FiRM, sDOLA & jrDOLA audits, bug bounty programs and safety scores.",
};

const INVERSE = "https://www.inverse.finance";

type AuditLink = { label: string; href: string };
type AuditSection = {
  label: string;
  description?: string;
  href?: string;
  icon: typeof FileText;
  links: AuditLink[];
};

const SECTIONS: AuditSection[] = [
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
    links: [
      { label: "By Sherlock, live since March 30th, 2026", href: "https://audits.sherlock.xyz/bug-bounties/233/" },
    ],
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

export default function AuditsPage() {
  return (
    <div className="relative mx-auto max-w-3xl px-4 py-10 sm:px-6 sm:py-14">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 -top-20 mx-auto h-72 max-w-2xl rounded-full bg-primary/10 blur-3xl"
      />

      <div className="relative mb-10 text-center">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Audits</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          FiRM is built safety-first. Below are the third-party audits, bug bounty programs and safety scores for
          FiRM, sDOLA and jrDOLA.
        </p>
      </div>

      <div className="relative space-y-6">
        {SECTIONS.map((section) => {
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
                    section.description && (
                      <p className="text-sm text-muted-foreground">{section.description}</p>
                    )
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
    </div>
  );
}
