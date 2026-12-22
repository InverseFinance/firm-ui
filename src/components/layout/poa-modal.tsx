"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { getAddress, type Hex } from "viem";
import { useAccount, useSignMessage } from "wagmi";
import { FileSignature, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { POA_MESSAGE, POA_TEXTS } from "@/config/proof-of-agreement";
import {
  getPoaRequest,
  getServerPoaRequest,
  prefetchPoaStatus,
  savePoaSignature,
  settlePoaRequest,
  subscribePoaRequest,
  type PoaRequest,
} from "@/lib/poa";
import { shortAddress } from "@/lib/format";
import { isUserRejection } from "@/lib/utils";

const REJECTED_MESSAGE = "You didn't sign, so your agreement isn't recorded.";
const SIGN_FAILED_MESSAGE = "Your wallet couldn't sign the agreement. Please try again.";
const NOT_VERIFIED_MESSAGE = "The signature couldn't be verified as this wallet's, so your agreement isn't recorded.";
const NOT_RECORDED_MESSAGE = "Your agreement couldn't be recorded. Please try again.";

// a gutter on phones, and scrolls rather than spilling off a short window
const CONTENT_CLASS = "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl overflow-y-auto";

/**
 * The proof of agreement (see lib/poa): the terms, which the connected wallet signs before it enters
 * its first position, as on inverse-web. Opened by usePoaGate, which waits for its answer. Mounted once
 * in the root layout, where it also reads ahead whether the connected wallet has signed.
 */
export function PoaModal() {
  const { request, open } = useSyncExternalStore(subscribePoaRequest, getPoaRequest, getServerPoaRequest);
  const { address } = useAccount();

  useEffect(() => {
    if (address) prefetchPoaStatus(getAddress(address));
  }, [address]);

  // asked for a wallet that's no longer the connected one (switched, or disconnected): dropped
  useEffect(() => {
    if (open && request && address?.toLowerCase() !== request.account.toLowerCase()) {
      settlePoaRequest(request.id, false);
    }
  }, [open, request, address]);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && request) settlePoaRequest(request.id, false);
      }}
    >
      {/* each request starts afresh; the last one stays while the dialog closes */}
      {request && <PoaContent key={request.id} request={request} />}
    </Dialog>
  );
}

function PoaContent({ request }: { request: PoaRequest }) {
  const { signMessageAsync } = useSignMessage();
  const [step, setStep] = useState<"idle" | "signing" | "saving">("idle");
  const [error, setError] = useState("");

  const sign = async () => {
    setError("");
    setStep("signing");
    let signature: Hex;
    try {
      signature = await signMessageAsync({ account: request.account, message: POA_MESSAGE });
    } catch (e) {
      setStep("idle");
      setError(isUserRejection(e) ? REJECTED_MESSAGE : SIGN_FAILED_MESSAGE);
      return;
    }
    // recorded even if the dialog was closed meanwhile: the wallet did sign
    setStep("saving");
    const saved = await savePoaSignature(request.account, signature).catch(() => ({ ok: false as const, status: 0 }));
    if (!saved.ok) {
      setStep("idle");
      setError(saved.status === 401 ? NOT_VERIFIED_MESSAGE : NOT_RECORDED_MESSAGE);
      return;
    }
    settlePoaRequest(request.id, true);
  };

  return (
    <DialogContent
      className={CONTENT_CLASS}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        const { opener } = request;
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      }}
    >
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <FileSignature className="size-4" />
          </span>
          Proof of Agreement
        </DialogTitle>
        <DialogDescription>
          Please sign a message with your wallet to confirm your agreement to the following terms. It&apos;s free, not
          a transaction, and asked once for each wallet.
        </DialogDescription>
      </DialogHeader>
      {/* focusable, so it scrolls with the keyboard when it's taller than the window allows */}
      <div
        tabIndex={0}
        aria-label="Terms to sign"
        className="max-h-[45dvh] space-y-3 overflow-y-auto rounded-xl border border-border/70 bg-muted/30 p-4 text-sm leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        {POA_TEXTS.map((text) => (
          <p key={text}>{text}</p>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">
        If you can&apos;t accept the agreement, you can still exit your positions, if you have any.
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="space-y-2">
        <div className="flex gap-2.5">
          <Button variant="outline" size="lg" className="flex-1" onClick={() => settlePoaRequest(request.id, false)}>
            Cancel
          </Button>
          <Button size="lg" className="flex-1" disabled={step !== "idle"} onClick={sign}>
            {step !== "idle" && <Loader2 className="animate-spin" />}
            {step === "signing" ? "Confirm in your wallet…" : step === "saving" ? "Recording…" : "Sign"}
          </Button>
        </div>
        <p className="text-center text-xs text-muted-foreground">Signing as {shortAddress(request.account)}</p>
      </div>
    </DialogContent>
  );
}
