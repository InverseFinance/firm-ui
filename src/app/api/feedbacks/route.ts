import { listFeedbacks } from "@/lib/server/feedback";

// Redis, a TCP client: the Node.js runtime. Nothing cached, each answer is the moment's
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// every feedback kept, newest first, obvious spam left out (?filtered=1 lists it apart)
export const GET = listFeedbacks;
