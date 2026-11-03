"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount, useConfig } from "wagmi";
import { connect, switchAccount } from "@wagmi/core";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { ArrowUpRight, Check, Copy, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSafePairingUri } from "@/lib/safe-walletconnect";

/**
 * Opened as a Safe App (in Safe{Wallet}'s iframe), the account is the Safe:
 * connected here, ahead of an extension that may be authorized in the iframe too.
 * wagmi's own reconnect tries the Safe only once on load, and not first.
 */
export function SafeAppConnect() {
  const config = useConfig();
  const { connector, status } = useAccount();

  useEffect(() => {
    const isInIframe = window.parent !== window;
    const safeConnector = config.connectors.find((x) => x.id === "safe");
    if (!isInIframe || !safeConnector || connector?.id === "safe" || status === "connecting" || status === "reconnecting") {
      return;
    }
    let isCancelled = false;
    safeConnector
      .getProvider()
      // no Safe{Wallet} around to answer, e.g. in another site's iframe
      .catch(() => undefined)
      .then((provider) => {
        if (!provider || isCancelled) return;
        // already connected in the background (e.g. by wagmi's reconnect): made the account
        return config.state.connections.has(safeConnector.uid)
          ? switchAccount(config, { connector: safeConnector })
          : connect(config, { connector: safeConnector });
      })
      .catch((error) => console.error("Failed to connect the Safe", error));
    return () => {
      isCancelled = true;
    };
  }, [config, connector?.id, status]);

  return null;
}

// RainbowKit's own test for its phone layout (Android, iPhone, iPad), which shows no
// QR code: a wallet is opened by its link, and the Safe has none
const isRainbowKitMobile = () =>
  /android|iPhone|iPod|iPad/i.test(navigator.userAgent) ||
  (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * While the wallet list's Safe is pairing on a phone, its link to paste in the Safe
 * app or Safe{Wallet}: there RainbowKit shows neither its QR code nor the link. On
 * a computer, the QR code's view has the link (qrCode.copyLink).
 */
export function SafePairingHelp() {
  const uri = useSafePairingUri();
  const { connectModalOpen } = useConnectModal();
  const [copied, setCopied] = useState(false);

  useEffect(() => setCopied(false), [uri]);

  if (!uri || !connectModalOpen || !isRainbowKitMobile()) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
    } catch {
      // clipboard blocked: the QR code is still there
    }
  };

  // above RainbowKit's modal, which is portalled to the body too
  return createPortal(
    <div className="fixed inset-x-0 bottom-4 z-[2147483647] flex justify-center px-4">
      <div className="flex w-full max-w-xl flex-col gap-3 rounded-xl border border-border bg-popover p-3 text-popover-foreground shadow-2xl sm:flex-row sm:items-center">
        <div className="flex flex-1 items-start gap-2.5">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
          <p className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Connecting a Safe?</span> Copy its link and paste it in
            the Safe app&apos;s WalletConnect, or in Safe{"{Wallet}"} (WalletConnect icon, at its top).
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button size="sm" variant="outline" onClick={copy}>
            {copied ? <Check /> : <Copy />}
            {copied ? "Copied" : "Copy link"}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              void copy();
              window.open("https://app.safe.global/", "_blank", "noreferrer");
            }}
          >
            Open Safe{"{Wallet}"} <ArrowUpRight />
          </Button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
