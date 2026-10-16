"use client";

// Last resort: the root layout itself crashed (providers, header), so this
// replaces it and has to bring its own <html>, <body> and styles.
import { RouteError } from "@/components/layout/error-boundary";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  return (
    // dark is the app's default theme
    <html lang="en" className="dark">
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <title>FiRM | Something went wrong</title>
        <RouteError error={error} retry={unstable_retry ?? reset} title="FiRM couldn't be displayed" />
      </body>
    </html>
  );
}
