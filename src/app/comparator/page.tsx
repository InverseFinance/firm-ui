import type { Metadata } from "next";
import { ComparatorView } from "@/components/comparator/comparator-view";

export const metadata: Metadata = {
  title: "Rate Comparator — Fixed vs. variable borrow rates",
  description:
    "Compare FiRM's fixed borrow rate with the variable stablecoin borrow rates of Aave, Compound, Spark, Curve, Fraxlend, Fluid and Monolith.",
  alternates: { canonical: "/comparator" },
};

export default function ComparatorPage() {
  return <ComparatorView />;
}
