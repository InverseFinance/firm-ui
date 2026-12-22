import { getFeedbackQuota, postFeedback } from "@/lib/server/feedback";

// Redis, a TCP client: the Node.js runtime. Nothing cached, each answer is the moment's
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// what can still be sent (?kind=exit&chainId=&market= for an exit answer's)
export const GET = getFeedbackQuota;
// a feedback: a Feedback tab's bug, feature request or comment, or an exit answer
export const POST = postFeedback;
