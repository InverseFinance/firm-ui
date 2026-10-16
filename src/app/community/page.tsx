import type { Metadata } from "next";
import { CommunityView } from "@/components/community/community-view";

export const metadata: Metadata = {
  title: { absolute: "Community — FiRM by Inverse Finance" },
  description: "Suggest collaterals, vote on polls, and follow governance proposals for FiRM and the Inverse Finance DAO.",
};

export default function CommunityPage() {
  return <CommunityView />;
}
