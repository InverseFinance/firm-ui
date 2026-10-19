import type { Metadata } from "next";

// the page is a client component, so its metadata lives here
export const metadata: Metadata = {
  title: "FAQ — Fixed rates, DBR and DOLA",
  description: "Everything you need to know about FiRM, fixed rates with DBR, and the DOLA stablecoin.",
  alternates: { canonical: "/faq" },
};

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
