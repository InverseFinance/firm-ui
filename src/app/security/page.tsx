import type { Metadata } from "next";
import { SecurityView } from "@/components/security/security-view";

export const metadata: Metadata = {
  title: { absolute: "Security — FiRM by Inverse Finance" },
  description: "FiRM's safety features, third-party audits, bug bounty programs and safety scores.",
};

export default function SecurityPage() {
  return <SecurityView />;
}
