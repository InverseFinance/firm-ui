import type { Metadata } from "next";

// the page is a client component, so its metadata lives here
export const metadata: Metadata = {
  title: "Stats — Markets, positions, users and revenues",
  description: "Live market distribution, positions, users, fees and on-chain events across FiRM.",
  alternates: { canonical: "/stats" },
};

export default function StatsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
