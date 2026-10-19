import type { Metadata } from "next";

// the page is a client component, so its metadata lives here
export const metadata: Metadata = {
  title: "Borrowing Credits — Manage your DBR",
  description:
    "Track your DBR runway, see how DBR fixes your borrow rate, plan with the calculators and top up your DBR with any token.",
  alternates: { canonical: "/my-credits" },
};

export default function MyCreditsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
