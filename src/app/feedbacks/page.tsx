import type { Metadata } from "next";
import { FeedbacksView } from "@/components/feedback/feedbacks-view";

// Out of search results: nothing links here (nor the sitemap), and a crawler that finds it anyway is told
// not to list it
export const metadata: Metadata = {
  title: "Feedbacks",
  robots: { index: false, follow: false },
};

export default function FeedbacksPage() {
  return <FeedbacksView />;
}
