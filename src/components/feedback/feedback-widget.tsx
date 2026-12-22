"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAccount } from "wagmi";
import { toast } from "sonner";
import {
  Bug,
  Coins,
  Lightbulb,
  Loader2,
  MessageSquare,
  MessageSquareText,
  type LucideIcon,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FeedbackLimitNotice, FeedbackTextField } from "@/components/feedback/feedback-fields";
import { RequestCollateralForm, type CollateralDraft } from "@/components/requests/request-collateral-form";
import { useConnectModalAside } from "@/hooks/use-connect-modal-aside";
import {
  FEEDBACK_TEXT_MIN,
  FEEDBACK_TOPICS,
  getFeedbackTextLength,
  isLikelySpam,
  type FeedbackTopic,
} from "@/lib/feedback";
import { FEEDBACK_SPAM_MESSAGE, sendFeedback, useFeedbackQuota } from "@/lib/feedback-client";
import { shortAddress } from "@/lib/format";

// the dialog's topics: the feedbacks /api/feedback takes, and a request for a new collateral
type Topic = FeedbackTopic | "collateral";

const TOPICS: { value: Topic; label: string }[] = [...FEEDBACK_TOPICS, { value: "collateral", label: "Collateral" }];

const TOPIC_ICONS: Record<Topic, LucideIcon> = {
  bug: Bug,
  feature: Lightbulb,
  comment: MessageSquare,
  collateral: Coins,
};

const PLACEHOLDERS: Record<FeedbackTopic, string> = {
  bug: "What went wrong, and what were you doing?",
  feature: "What would you like FiRM to do?",
  comment: "What would you like to tell us?",
};

// a gutter on phones, and scrolls rather than spilling off a short window
const CONTENT_CLASS = "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto";

/**
 * The Feedback tab, on the right edge of every page: a bug, a feature request or a comment, in 50 to 256
 * characters, or a request for a new collateral. A feedback is sent with the connected wallet, if any, and
 * the page it's sent from: always the page, and the network only with the wallet, as /api/feedback
 * expects (other requests are a script's). A collateral request is the Community page's: signed by the
 * wallet, sent to the Inverse API and listed on that page.
 */
export function FeedbackWidget() {
  const { address, chainId } = useAccount();
  const pathname = usePathname();
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [topic, setTopic] = useState<Topic>("bug");
  // the topic's field takes the focus as the dialog opens, not when a topic is picked: the tab keeps it
  // then, so that the arrow keys go on moving between the tabs
  const [isTopicPicked, setIsTopicPicked] = useState(false);
  // kept when the dialog closes (or steps aside for the wallet's connection), until it's sent
  const [text, setText] = useState("");
  const [collateralDraft, setCollateralDraft] = useState<CollateralDraft>();
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  const { isLimited, retryAt, limitedBy } = useFeedbackQuota("tab", isOpen);
  const aside = useConnectModalAside(isOpen);
  const topicTitle = FEEDBACK_TOPICS.find((t) => t.value === topic)?.title;

  const open = () => {
    setIsOpen(true);
    setIsTopicPicked(false);
  };

  const close = () => {
    setIsOpen(false);
    setError("");
  };

  const send = async () => {
    if (topic === "collateral") return;
    // obvious spam isn't sent: the server would refuse it
    if (isLikelySpam(text)) {
      setError(FEEDBACK_SPAM_MESSAGE);
      return;
    }
    setIsSending(true);
    setError("");
    const result = await sendFeedback({
      kind: topic,
      text,
      ...(address && { account: address, chainId }),
      path: pathname || "/",
    });
    setIsSending(false);
    if (result.ok) {
      setText("");
      close();
      toast.success("Feedback sent", { description: "Thank you for helping us improve FiRM." });
    } else if (result.message) {
      // a limit reached shows as the notice, from the quota the server answered with, unless it can't say until when
      setError(result.message);
    }
  };

  // the Community page's first tab lists the requests, the one its URL's hash names (a hash set on the
  // page itself, as it doesn't hear a router push that only changes the hash)
  const showCollateralRequests = () => {
    if (pathname === "/community") window.location.hash = "requests";
    else router.push("/community#requests");
  };

  const onCollateralRequested = () => {
    setCollateralDraft(undefined);
    close();
    toast.success("Collateral request sent", {
      description: "Thank you! It will show up in the Community page's requests shortly.",
      action: { label: "View", onClick: showCollateralRequests },
      // time to reach for View, as with the "View in Safe" toasts
      duration: 10_000,
    });
  };

  return (
    <Dialog open={aside.open} onOpenChange={(next) => (next ? open() : close())}>
      {/* the dialog's trigger: closing the dialog puts the focus back on it */}
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Send feedback"
          title="Send feedback"
          className="fixed right-0 top-1/2 z-40 flex -translate-y-1/2 cursor-pointer flex-col items-center gap-2 rounded-l-lg border border-r-0 border-border bg-card px-1.5 py-2.5 text-muted-foreground shadow-md transition-colors hover:border-primary/50 hover:text-foreground sm:py-3"
        >
          <MessageSquareText className="size-4" />
          <span className="hidden rotate-180 text-xs font-semibold tracking-wide [writing-mode:vertical-rl] sm:block">
            Feedback
          </span>
        </button>
      </DialogTrigger>

      <DialogContent className={CONTENT_CLASS} onCloseAutoFocus={aside.onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Send feedback</DialogTitle>
          <DialogDescription>
            Report a bug, request a feature, suggest a new collateral or leave a comment.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <Tabs
            value={topic}
            onValueChange={(value) => {
              setTopic(value as Topic);
              setIsTopicPicked(true);
            }}
          >
            {/* two rows on phones, where four don't fit in one */}
            <TabsList aria-label="Feedback type" className="grid h-auto w-full grid-cols-2 sm:grid-cols-4">
              {TOPICS.map((t) => {
                const Icon = TOPIC_ICONS[t.value];
                return (
                  <TabsTrigger key={t.value} value={t.value} className="gap-1.5 px-2">
                    <Icon className="size-3.5" />
                    {t.label}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
          {topic === "collateral" ? (
            <RequestCollateralForm
              initial={collateralDraft}
              onDraftChange={setCollateralDraft}
              focusOnMount={!isTopicPicked}
              onSubmitted={onCollateralRequested}
            />
          ) : (
            <>
              <FeedbackTextField
                focusOnMount={!isTopicPicked}
                ariaLabel={topicTitle}
                placeholder={PLACEHOLDERS[topic]}
                value={text}
                // an error about the text (e.g. refused as spam) is gone once it's edited
                onValueChange={(value) => {
                  setText(value);
                  setError("");
                }}
              />
              {address && (
                <p className="text-xs text-muted-foreground">
                  Sent with your wallet address, {shortAddress(address, 4, false)}.
                </p>
              )}
              {isLimited && retryAt && <FeedbackLimitNotice budget="tab" limitedBy={limitedBy} retryAt={retryAt} />}
              {error && (
                <p role="alert" className="text-sm text-destructive">
                  {error}
                </p>
              )}
              <Button
                size="lg"
                className="w-full"
                disabled={getFeedbackTextLength(text) < FEEDBACK_TEXT_MIN || isLimited || isSending}
                onClick={send}
              >
                {isSending && <Loader2 className="animate-spin" />}
                {topicTitle}
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
