"use client";

// Any page that crashes past its own section boundaries lands here, inside the
// root layout, so the header and nav stay usable.
import { RouteError } from "@/components/layout/error-boundary";

export default function PageError({
  error,
  reset,
  unstable_retry,
}: {
  error: Error & { digest?: string };
  reset: () => void;
  unstable_retry?: () => void;
}) {
  return (
    <RouteError
      error={error}
      retry={unstable_retry ?? reset}
      title="This page couldn't be displayed"
      back={{ href: "/markets", label: "Go to markets" }}
    />
  );
}
