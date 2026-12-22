"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Clock } from "lucide-react";
import {
  FEEDBACK_IP_LIMITS,
  FEEDBACK_LIMIT,
  FEEDBACK_TEXT_MAX,
  FEEDBACK_TEXT_MIN,
  getFeedbackTextLength,
  type FeedbackBudget,
  type FeedbackLimitScope,
} from "@/lib/feedback";
import { formatFeedbackRetryAt } from "@/lib/feedback-client";
import { cn } from "@/lib/utils";

/**
 * A feedback in the sender's words: FEEDBACK_TEXT_MIN to FEEDBACK_TEXT_MAX characters. Under it, how many
 * more it needs (counted as the server counts them: a run of spaces or line breaks as one), and how many
 * it has.
 */
export function FeedbackTextField({
  value,
  onValueChange,
  placeholder,
  ariaLabel,
  focusOnMount,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  focusOnMount?: boolean;
}) {
  const counterId = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const length = getFeedbackTextLength(value);
  const missing = FEEDBACK_TEXT_MIN - length;
  const hint = !length
    ? `At least ${FEEDBACK_TEXT_MIN} characters`
    : missing > 0
      ? `${missing} more ${missing === 1 ? "character" : "characters"} needed`
      : "";

  useEffect(() => {
    if (focusOnMount) ref.current?.focus();
  }, [focusOnMount]);

  return (
    <div className="space-y-1.5">
      <textarea
        ref={ref}
        aria-describedby={counterId}
        aria-label={ariaLabel}
        maxLength={FEEDBACK_TEXT_MAX}
        placeholder={placeholder}
        rows={4}
        value={value}
        onChange={(e) => onValueChange(e.target.value)}
        className="flex w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      />
      <p id={counterId} className="flex justify-between gap-3 text-xs tabular-nums">
        <span className="text-muted-foreground">{hint}</span>
        <span className={cn(value.length >= FEEDBACK_TEXT_MAX ? "text-warning" : "text-muted-foreground/70")}>
          {value.length}/{FEEDBACK_TEXT_MAX}
        </span>
      </p>
    </div>
  );
}

// what a limit allows, as the notice says it
function getLimitRule(budget: FeedbackBudget, limitedBy: FeedbackLimitScope) {
  if (limitedBy === "all") {
    return `Up to ${FEEDBACK_LIMIT} ${budget === "exit" ? "answers to this question" : "feedbacks"} can be sent in 24 hours, by all users together.`;
  }
  const limit = FEEDBACK_IP_LIMITS[budget];
  return budget === "exit"
    ? `${limit === 1 ? "Only one answer" : `Up to ${limit} answers`} a day for each market can be sent from one internet connection.`
    : `Up to ${limit} feedbacks a day can be sent from one internet connection.`;
}

/**
 * A limit reached: the budget's, which all senders share, or this internet connection's (its IP's) for
 * the day. Which, and when one can be sent again, kept current while it shows.
 */
export function FeedbackLimitNotice({
  budget,
  retryAt,
  limitedBy = "all",
}: {
  budget: FeedbackBudget;
  retryAt: number;
  limitedBy?: FeedbackLimitScope;
}) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <div role="status" className="flex gap-2.5 rounded-lg bg-warning/10 px-3 py-2.5 text-sm text-warning">
      <Clock className="mt-0.5 size-4 shrink-0" />
      <p>
        <span className="font-semibold">Feedback limit reached.</span> {getLimitRule(budget, limitedBy)} You can send
        yours {formatFeedbackRetryAt(retryAt, now)}.
      </p>
    </div>
  );
}
