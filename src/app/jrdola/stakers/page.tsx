import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { JrDolaStakersTable } from "@/components/junior/jrdola-stakers-table";
import { ErrorBoundary } from "@/components/layout/error-boundary";

export const metadata: Metadata = {
  title: "jrDOLA stakers",
  description:
    "Every jrDOLA position: balance, queued withdrawal and where it sits in the exit-window cycle.",
  alternates: { canonical: "/jrdola/stakers" },
};

export default function JrDolaStakersPage() {
  return (
    <div className="relative mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
      {/* decorative glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[42rem] max-w-full -translate-x-1/2 rounded-full bg-primary/10 blur-3xl"
      />

      <section className="relative mb-8 space-y-3">
        <Link
          href="/jrdola"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to jrDOLA
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">jrDOLA stakers</h1>
        <p className="max-w-2xl text-muted-foreground">
          Every jrDOLA position, with any queued withdrawal and its place in the exit-window cycle.
          Unstaking is queued: a withdrawal waits out its delay, then has to be completed inside the
          exit window.
        </p>
      </section>

      <section className="relative">
        <ErrorBoundary name="jrDOLA stakers">
          <JrDolaStakersTable />
        </ErrorBoundary>
      </section>
    </div>
  );
}
