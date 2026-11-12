"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAccount, useConfig } from "wagmi";
import { connect, switchAccount } from "@wagmi/core";
import { useConnectModal } from "@rainbow-me/rainbowkit";
import { ArrowUpRight, Check, Copy, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { getSafeAppUrl, useSafeAccount } from "@/lib/safe";
import { useSafePairingUri } from "@/lib/safe-walletconnect";
import { isSafeConnector } from "@/lib/tx-send";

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

// "Don't show again" (this browser), and shown already (this tab's session)
const HINT_OFF_KEY = "firm:safe-app-hint-off";
const HINT_SHOWN_KEY = "firm:safe-app-hint-shown";
const HINT_TOAST_ID = "safe-app-hint";

// storage can be blocked (a private window, site data off): the hint then just shows again
const readFlag = (storage: () => Storage, key: string) => {
  try {
    return storage().getItem(key) === "1";
  } catch {
    return false;
  }
};
const writeFlag = (storage: () => Storage, key: string, on: boolean) => {
  try {
    if (on) storage().setItem(key, "1");
    else storage().removeItem(key);
  } catch {
    // not kept
  }
};

/**
 * A Safe connected some other way than as a Safe App (the wallet list's Safe over
 * WalletConnect, a wallet holding it like Rabby): a toast suggesting FiRM opened
 * in Safe{Wallet} as a custom Safe App, where it connects to the Safe directly and
 * batches its transactions. Once a session, until "Don't show again".
 */
export function SafeAppHint() {
  const { address, connector, status } = useAccount();
  const { safe } = useSafeAccount(address);
  const isSafe = !!safe || isSafeConnector(connector);
  const inSafeApp = connector?.id === "safe";
  const shown = useRef(false);

  useEffect(() => {
    // in an iframe, e.g. Safe{Wallet}'s before SafeAppConnect has connected its Safe
    if (status !== "connected" || !address || !isSafe || inSafeApp || window.parent !== window) return;
    if (shown.current || readFlag(() => localStorage, HINT_OFF_KEY) || readFlag(() => sessionStorage, HINT_SHOWN_KEY)) {
      return;
    }
    shown.current = true;
    writeFlag(() => sessionStorage, HINT_SHOWN_KEY, true);
    toast("Open FiRM as a Safe App", {
      id: HINT_TOAST_ID,
      description: <SafeAppHintBody url={getSafeAppUrl(address, window.location.origin)} />,
      duration: 30_000,
    });
  }, [status, address, isSafe, inSafeApp]);

  return null;
}

// its link under the text rather than as the toast's action, which would narrow it
function SafeAppHintBody({ url }: { url: string }) {
  const [off, setOff] = useState(() => readFlag(() => localStorage, HINT_OFF_KEY));
  return (
    <div className="mt-1 space-y-3">
      <p>In Safe{"{Wallet}"}, FiRM connects to your Safe directly and batches its transactions into one, which leverage needs.</p>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <label className="flex cursor-pointer select-none items-center gap-2">
          <input
            type="checkbox"
            checked={off}
            onChange={(e) => {
              setOff(e.target.checked);
              writeFlag(() => localStorage, HINT_OFF_KEY, e.target.checked);
            }}
            className="size-3.5 accent-[var(--color-primary)]"
          />
          Don&apos;t show again
        </label>
        <Button asChild size="sm">
          <a href={url} target="_blank" rel="noopener noreferrer" onClick={() => toast.dismiss(HINT_TOAST_ID)}>
            Open in Safe{"{Wallet}"} <ArrowUpRight />
          </a>
        </Button>
      </div>
    </div>
  );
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
