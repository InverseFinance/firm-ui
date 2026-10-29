"use client";

// Any page that crashes past its own section boundaries lands here, inside the
// root layout, so the header and nav stay usable.
import { RouteError } from "@/components/layout/error-boundary";

export default function PageError({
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
      title="This page couldn't be displayed"
      back={{ href: "/markets", label: "Go to markets" }}
    />
  );
}
