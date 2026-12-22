"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { Address, Hex } from "viem";
import { useAccount, useSignMessage, useSwitchChain } from "wagmi";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { FeedbackLimitNotice, FeedbackTextField } from "@/components/feedback/feedback-fields";
import {
  EXIT_REASONS,
  FEEDBACK_TEXT_MIN,
  cleanFeedbackText,
  getExitFeedbackMessage,
  getFeedbackTextLength,
  isLikelySpam,
  type ExitReason,
  type ExitType,
} from "@/lib/feedback";
import {
  FEEDBACK_SPAM_MESSAGE,
  closeExitFeedback,
  markExitFeedbackAsked,
  sendFeedback,
  useExitFeedbackRequest,
  useFeedbackQuota,
} from "@/lib/feedback-client";
import { getSafeMessageHash } from "@/lib/safe-message";
import {
  fetchSafeAccount,
  getSafeDomainSeparator,
  getSafeOwnerSignature,
  useSafeAccount,
  waitForSafeOwnerSignature,
  type SafeOwnerSignature,
} from "@/lib/safe";
import { shortAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

// once the transaction just confirmed, the server's node may not have it yet: sent again a few times
const PENDING_RETRIES = 3;
const PENDING_RETRY_MS = 4_000;

const REJECTED_MESSAGE = "You didn't sign, so your answer wasn't sent.";
const SIGN_FAILED_MESSAGE = "Your wallet couldn't sign your answer. Please try again.";
const NO_SIGNATURE_MESSAGE = "Your wallet didn't return a signature, so your answer wasn't sent.";
const SAFE_ONCHAIN_MESSAGE =
  "Your Safe signs messages on-chain, which this question can't use, so your answer wasn't sent. To answer, turn off \"Always use on-chain signatures\" in Safe{Wallet}'s settings, under Safe Apps.";

// a gutter on phones, and scrolls rather than spilling off a short window
const CONTENT_CLASS = "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto";

// the question's words, by how the borrower left: their position closed, or their debt repaid in full
// (the collateral may stay)
type ExitWords = { title: string; verb: string; wallet: string };

const EXIT_WORDS: Record<ExitType, ExitWords> = {
  closed: { title: "position closed", verb: "exit", wallet: "whose position closed" },
  repaid: { title: "debt repaid", verb: "repay", wallet: "whose debt was repaid" },
};

// the answer as signed: by the wallet, or for a Safe by one of its owners (`signer`)
type SignedAnswer = { message: string; signature: Hex; signer?: Address };
// what the wallet answered, or a Safe owner's signature found first
type WalletAnswer = { signature: Hex } | { error: unknown };
type FirstAnswer = WalletAnswer | { owner: SafeOwnerSignature };

// declined in the wallet (EIP-1193's 4001, as viem and wagmi wrap it), or Safe{Wallet}'s window closed
// in the Safe App
function isUserRejection(error: unknown) {
  let cause = error as { code?: unknown; name?: unknown; message?: unknown; cause?: unknown } | undefined;
  for (let depth = 0; cause && depth < 10; depth++, cause = cause.cause as typeof cause) {
    if (cause.code === 4001 || cause.name === "UserRejectedRequestError" || cause.message === "Transaction was rejected") {
      return true;
    }
  }
  return false;
}

/**
 * Why a borrower left: asked once a transaction of theirs closes their position on a FiRM market, or
 * repays all its debt (askWhyBorrowerLeft). Not asked while its answers' limit is reached: the one all
 * senders share (apart from the Feedback tab's), or this internet connection's for the market (an answer
 * a day). The answer is signed by the wallet that left (getExitFeedbackMessage), so the server can tell
 * it's the borrower's: free, no transaction. For a Safe that signs with several owners, the first of
 * them to sign it is enough (see sign). Mounted once in the root layout.
 */
export function ExitFeedbackModal() {
  const request = useExitFeedbackRequest();
  const { address, chainId: walletChainId } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { switchChainAsync } = useSwitchChain();
  // the answer as signed last: sent again as is, not signed again (e.g. once the server sees its transaction)
  const signed = useRef<SignedAnswer | null>(null);
  // The send under way, and how to stop its wait for a Safe owner's signature: a send for a question
  // closed, or another one asked, is dropped
  const sendRun = useRef(0);
  const stopSafeWait = useRef<(() => void) | null>(null);
  // from one internet connection, an answer a day on each market. Read afresh for each question: one kept
  // from an earlier question's read could ask it, then take it back once read
  const { isLimited, retryAt, limitedBy, isRead } = useFeedbackQuota(
    "exit",
    !!request,
    request ? { chainId: request.chainId, address: request.market } : undefined,
  );
  const [reason, setReason] = useState<ExitReason | null>(null);
  const [text, setText] = useState("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState("");
  // Asked if the limit isn't reached; once Send is pressed, the answer decides: refused at the limit, it
  // stays and says until when. Set before the answer: its quota can update the read one render ahead
  const [hasTriedToSend, setHasTriedToSend] = useState(false);
  // "Something else" picked with a click or a tap goes on to its field; picked with the arrow keys, focus
  // stays on the reasons, to go on through them
  const isPointerPick = useRef(false);
  const [isTextFocused, setIsTextFocused] = useState(false);
  const radioName = useId();
  // the wallet that left: the one to sign
  const isSigner = !!address && !!request && address.toLowerCase() === request.account.toLowerCase();
  // a Safe that signs with several owners: one of them is enough here
  const { safe } = useSafeAccount(isSigner ? address : undefined);
  const safeThreshold = safe && safe.threshold > 1 ? safe.threshold : undefined;

  // each exit is asked afresh
  useEffect(() => {
    setReason(null);
    setText("");
    setError("");
    setHasTriedToSend(false);
    setIsSending(false);
    signed.current = null;
    sendRun.current++;
    stopSafeWait.current?.();
  }, [request]);

  useEffect(() => () => stopSafeWait.current?.(), []);

  // held back by a limit, it isn't asked (nor counted as asked: the next exit is); shown, it's asked
  useEffect(() => {
    if (!request || !isRead || hasTriedToSend) return;
    if (isLimited) closeExitFeedback();
    else markExitFeedbackAsked(request);
  }, [request, isRead, isLimited, hasTriedToSend]);

  // how the next reason is picked: a pointer down before it, or a key
  useEffect(() => {
    if (!request) return;
    const onPointerDown = () => {
      isPointerPick.current = true;
    };
    const onKeyDown = () => {
      isPointerPick.current = false;
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [request]);

  if (!request || !isRead || (isLimited && !hasTriedToSend)) return null;

  const words = EXIT_WORDS[request.exitType];
  const isOther = reason === "other";
  const canSend =
    !!reason && (!isOther || getFeedbackTextLength(text) >= FEEDBACK_TEXT_MIN) && isSigner && !isLimited && !isSending;

  /**
   * The answer signed, or why it isn't. By the wallet; for a Safe, as soon as one of its owners signed it
   * (getSafeOwnerSignature): Safe{Wallet} answers the app only once enough of them did, which a
   * multisig's other owners are unlikely to for an answer, and the server takes one owner's signature.
   * isSafeWindowOpen: Safe{Wallet}'s window is still open, waiting for the other owners
   */
  const sign = async (
    message: string,
    account: Address,
  ): Promise<{ signed: SignedAnswer; isSafeWindowOpen?: boolean } | { error: string }> => {
    const { chainId } = request;
    const isSafe = !!(await fetchSafeAccount(account).catch(() => null));
    const safeMessageHash = isSafe
      ? await getSafeDomainSeparator(account).then(
          (domainSeparator) => getSafeMessageHash(domainSeparator, message),
          () => undefined,
        )
      : undefined;
    const getOwnerSigned = async (): Promise<SignedAnswer | undefined> => {
      const owner = safeMessageHash && (await getSafeOwnerSignature(safeMessageHash).catch(() => undefined));
      return owner ? { message, signature: owner.signature, signer: owner.owner } : undefined;
    };
    // signed by an owner already, e.g. Safe{Wallet}'s window closed before the answer was sent: not asked again
    const signedBefore = await getOwnerSigned();
    if (signedBefore) return { signed: signedBefore };
    try {
      // a smart account's signature holds on its own network only
      if (walletChainId !== chainId) await switchChainAsync({ chainId: chainId as 1 });
    } catch (e) {
      return { error: isUserRejection(e) ? REJECTED_MESSAGE : SIGN_FAILED_MESSAGE };
    }
    const controller = new AbortController();
    stopSafeWait.current = () => controller.abort();
    const fromWallet: Promise<WalletAnswer> = signMessageAsync({ account, message }).then(
      (signature) => ({ signature }),
      (error: unknown) => ({ error }),
    );
    // an owner's signature once Safe's service has it, or else (given up) what the wallet answers
    const fromOwner: Promise<FirstAnswer> = safeMessageHash
      ? waitForSafeOwnerSignature(safeMessageHash, controller.signal).then<FirstAnswer>((owner) =>
          owner ? { owner } : fromWallet,
        )
      : fromWallet;
    const first: FirstAnswer = await Promise.race([fromWallet, fromOwner]);

    controller.abort();
    if ("owner" in first) {
      return { signed: { message, signature: first.owner.signature, signer: first.owner.owner }, isSafeWindowOpen: true };
    }
    if ("signature" in first && first.signature && first.signature !== "0x") {
      return { signed: { message, signature: first.signature } };
    }
    // Safe{Wallet}'s window closed after an owner signed, or the wallet answered without a signature
    const ownerSigned = await getOwnerSigned();
    if (ownerSigned) return { signed: ownerSigned };
    if ("error" in first) return { error: isUserRejection(first.error) ? REJECTED_MESSAGE : SIGN_FAILED_MESSAGE };
    // a Safe signing on-chain: a transaction to sign it, which this doesn't wait for
    return { error: isSafe ? SAFE_ONCHAIN_MESSAGE : NO_SIGNATURE_MESSAGE };
  };

  const send = async () => {
    if (!reason || !address) return;
    const run = ++sendRun.current;
    const isCurrent = () => sendRun.current === run;
    // as stored and signed
    const answer = isOther ? cleanFeedbackText(text) : undefined;

    setError("");
    // obvious spam isn't signed nor sent: the server would refuse it
    if (answer && isLikelySpam(answer)) {
      setError(FEEDBACK_SPAM_MESSAGE);
      return;
    }
    setIsSending(true);
    setHasTriedToSend(true);
    const message = getExitFeedbackMessage({
      exitType: request.exitType,
      marketName: request.marketName,
      account: request.account,
      txHash: request.txHash,
      reason,
      text: answer,
    });
    let answerSigned = signed.current?.message === message ? signed.current : undefined;
    let isSafeWindowOpen = false;

    if (!answerSigned) {
      const result = await sign(message, address);
      if (!isCurrent()) return;
      if ("error" in result) {
        setIsSending(false);
        setError(result.error);
        return;
      }
      answerSigned = result.signed;
      isSafeWindowOpen = !!result.isSafeWindowOpen;
      signed.current = result.signed;
    }
    const payload = {
      kind: "exit" as const,
      exitType: request.exitType,
      reason,
      text: answer,
      account: request.account,
      chainId: request.chainId,
      market: request.market,
      txHash: request.txHash,
      signature: answerSigned.signature,
      ...(answerSigned.signer && { signer: answerSigned.signer }),
    };
    let result = await sendFeedback(payload);

    for (let retry = 0; !result.ok && result.code === "pending" && retry < PENDING_RETRIES; retry++) {
      await new Promise((resolve) => setTimeout(resolve, PENDING_RETRY_MS));
      if (!isCurrent()) return;
      result = await sendFeedback(payload);
    }
    if (result.ok) {
      toast.success("Feedback sent", {
        // Safe{Wallet}'s window waits for the other owners until it's closed
        description: isSafeWindowOpen
          ? "Thank you for telling us. You can close Safe{Wallet}'s window: your Safe's other owners don't need to sign."
          : "Thank you for telling us.",
      });
    }
    if (!isCurrent()) return;
    setIsSending(false);
    if (result.ok) closeExitFeedback();
    // at the limit, the notice says until when, or else the message does
    else if (result.message) setError(result.message);
  };

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) closeExitFeedback();
      }}
    >
      <DialogContent className={CONTENT_CLASS}>
        <DialogHeader>
          <DialogTitle>
            {request.marketName} {words.title}
          </DialogTitle>
          <DialogDescription>Help us improve FiRM: it takes a few seconds.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {/* native radios, hidden behind the cards: one Tab stop, the arrow keys go through the reasons */}
          <fieldset className="space-y-2">
            <legend className="mb-3 text-sm font-semibold">Let us know what made you {words.verb}:</legend>
            {EXIT_REASONS.map((r) => {
              const isSelected = reason === r.value;
              return (
                <label
                  key={r.value}
                  className={cn(
                    "relative flex w-full cursor-pointer items-center gap-3 rounded-lg border px-3.5 py-3 text-left text-sm transition-colors",
                    "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/60",
                    isSelected
                      ? "border-primary bg-primary/5 font-medium text-foreground"
                      : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                  )}
                >
                  <input
                    type="radio"
                    className="sr-only"
                    name={radioName}
                    value={r.value}
                    checked={isSelected}
                    onChange={() => {
                      setReason(r.value);
                      setError("");
                      setIsTextFocused(isPointerPick.current);
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-full border-[1.5px]",
                      isSelected ? "border-primary" : "border-muted-foreground/50",
                    )}
                  >
                    {isSelected && <span className="size-2 rounded-full bg-primary" />}
                  </span>
                  {r.label}
                </label>
              );
            })}
          </fieldset>
          {isOther && (
            <FeedbackTextField
              ariaLabel={`What made you ${words.verb}`}
              focusOnMount={isTextFocused}
              placeholder={`Tell us what made you ${words.verb}`}
              value={text}
              // an error about the text (e.g. refused as spam) is gone once it's edited
              onValueChange={(value) => {
                setText(value);
                setError("");
              }}
            />
          )}
          {isLimited && retryAt && <FeedbackLimitNotice budget="exit" limitedBy={limitedBy} retryAt={retryAt} />}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {!isSigner
              ? `To answer, connect the wallet ${words.wallet} (${shortAddress(request.account, 4, false)}): it signs the answer, for free.`
              : safeThreshold
                ? `Your Safe needs ${safeThreshold} owners to sign, but your signature is enough for this answer: it's sent as soon as you've signed in Safe{Wallet}. Signing is free and sends no transaction.`
                : "Your wallet signs your answer to show it's yours. Signing is free and sends no transaction."}
          </p>
          <div className="flex gap-2.5">
            <Button variant="outline" size="lg" className="flex-1" onClick={closeExitFeedback}>
              Not now
            </Button>
            <Button size="lg" className="flex-1" disabled={!canSend} onClick={send}>
              {isSending && <Loader2 className="animate-spin" />}
              Sign &amp; send
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
