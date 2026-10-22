"use client";

// The market page's sections each have their own boundary; this catches what's
// left (the header, stats and overview render inline in MarketView).
import { RouteError } from "@/components/layout/error-boundary";

export default function MarketError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <RouteError
      error={error}
      retry={retry}
      title="This market couldn't be displayed"
      back={{ href: "/markets", label: "All markets" }}
    />
  );
}
