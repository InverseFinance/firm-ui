"use client";

// Crash containment: a render error in one part of a page swaps that part for a
// short notice with a retry instead of blanking the whole app. Sections use
// <ErrorBoundary>, the route error.tsx files use <RouteError>.
import { Component, useEffect, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Where every caught crash ends up, the one place to plug in an error tracker. */
export function reportError(error: unknown, where: string) {
  console.error(`[firm-ui] ${where} crashed:`, error);
}

const REASSURANCE = "It's a display problem only, your funds and positions aren't affected.";

function ErrorDetails({ error }: { error: Error & { digest?: string } }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none hover:text-foreground">Details</summary>
      <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/60 p-2 text-left font-mono">
        {error.message || String(error)}
        {error.digest && `\nDigest: ${error.digest}`}
      </pre>
    </details>
  );
}

type Props = {
  children: ReactNode;
  /** the section as titled on the page ("Price chart"), for the notice and the log */
  name: string;
  /** "card" (default) stands in for a whole section, "inline" for a row or a small
   *  widget, "hidden" drops a non-essential extra without a trace */
  variant?: "card" | "inline" | "hidden";
  /** a notice of your own instead of the built-in ones */
  fallback?: ReactNode;
  /** clears the error when one of these changes, e.g. the market being shown */
  resetKeys?: readonly unknown[];
  className?: string;
};

type State = { error: Error | null };

const keysChanged = (a: readonly unknown[] = [], b: readonly unknown[] = []) =>
  a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: Error) {
    reportError(error, this.props.name);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && keysChanged(prev.resetKeys, this.props.resetKeys)) this.reset();
  }

  reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { name, variant = "card", fallback, className } = this.props;
    if (fallback !== undefined) return fallback;
    if (variant === "hidden") return null;

    if (variant === "inline") {
      return (
        <div
          role="alert"
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm",
            className,
          )}
        >
          <AlertTriangle className="size-4 shrink-0 text-destructive" />
          <span className="text-muted-foreground">
            <span className="font-medium text-foreground">{name}</span>{" "}couldn&apos;t be displayed.
          </span>
          <button type="button" onClick={this.reset} className="font-medium text-primary hover:underline">
            Try again
          </button>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className={cn("rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm", className)}
      >
        <div className="flex items-start gap-3">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
            <AlertTriangle className="size-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-2">
            <div>
              <p className="font-semibold text-foreground">{name} couldn&apos;t be displayed</p>
              <p className="mt-0.5 text-muted-foreground">{REASSURANCE}</p>
            </div>
            <Button size="sm" variant="outline" onClick={this.reset}>
              <RotateCcw /> Try again
            </Button>
            <ErrorDetails error={error} />
          </div>
        </div>
      </div>
    );
  }
}

/** Full-page notice for the route error.tsx files: the header and nav stay usable around it. */
export function RouteError({
  error,
  retry,
  title,
  back,
}: {
  error: Error & { digest?: string };
  retry: () => void;
  title: string;
  back?: { href: string; label: string };
}) {
  useEffect(() => {
    reportError(error, title);
  }, [error, title]);

  return (
    <div role="alert" className="mx-auto max-w-xl px-4 py-20 text-center sm:px-6">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
        <AlertTriangle className="size-6" />
      </span>
      <h1 className="mt-4 text-2xl font-semibold">{title}</h1>
      <p className="mt-2 text-muted-foreground">Something went wrong while showing this page. {REASSURANCE}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <Button onClick={retry}>
          <RotateCcw /> Try again
        </Button>
        {back && (
          <Button variant="outline" asChild>
            <Link href={back.href}>{back.label}</Link>
          </Button>
        )}
      </div>
      <div className="mx-auto mt-8 max-w-md">
        <ErrorDetails error={error} />
      </div>
    </div>
  );
}
