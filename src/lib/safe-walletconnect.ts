// A Safe multisig over WalletConnect: the "Safe" of the wallet list, its link
// pasted in Safe{Wallet} (or its QR code scanned by the Safe app). Inside Safe{Wallet}
// the app is a Safe App instead, and RainbowKit's safeWallet connects the Safe
// there (see SafeAppConnect). Ported from monolith-ui's lib/safeWalletConnect.ts.
//
// It's a WalletConnect connection of its own, apart from the WalletConnect entry:
// Safe{Wallet} only grants the methods a session asks for, and this one's asks for
// EIP-5792's batches (WalletConnect's EthereumProvider does by default), so a Safe
// gets an approval and what it's for, or a leverage loop, as one Safe transaction.
import { useSyncExternalStore } from "react";
import { createConnector } from "wagmi";
import { walletConnect, type WalletConnectParameters } from "wagmi/connectors";
import type { Wallet, WalletDetailsParams, RainbowKitWalletConnectParameters } from "@rainbow-me/rainbowkit";
import { safeWallet } from "@rainbow-me/rainbowkit/wallets";

export const SAFE_WALLETCONNECT_ID = "safeWalletConnect";

// set while this connection has a session: until then, nothing of WalletConnect
// loads for it on page load
const SESSION_FLAG = "firm:safe-walletconnect";
const STORAGE_PREFIX = "firm-safe-wc:";

function hasSession() {
  try {
    return localStorage.getItem(SESSION_FLAG) === "1";
  } catch {
    return false;
  }
}

function setHasSession(value: boolean) {
  try {
    if (value) localStorage.setItem(SESSION_FLAG, "1");
    else localStorage.removeItem(SESSION_FLAG);
  } catch {
    // private window: the session is restored only while the page is open
  }
}

// as WalletConnect's own storage serializes: strings as they are, bigints as "<digits>n"
function readItem(key: string) {
  const raw = localStorage.getItem(STORAGE_PREFIX + key);
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw, (_, value) => (typeof value === "string" && /^\d+n$/.test(value) ? BigInt(value.slice(0, -1)) : value));
  } catch {
    return raw;
  }
}

/**
 * This connection's WalletConnect storage, in localStorage under its own prefix.
 * The default is one IndexedDB for every WalletConnect client of the page, and a
 * client whose session ends clears every provider key it finds there: the
 * WalletConnect entry's session too.
 */
const storage: NonNullable<WalletConnectParameters["storage"]> = {
  async getKeys() {
    return Object.keys(localStorage)
      .filter((key) => key.startsWith(STORAGE_PREFIX))
      .map((key) => key.slice(STORAGE_PREFIX.length));
  },
  async getEntries<T>() {
    return (await storage.getKeys()).map((key): [string, T] => [key, readItem(key) as T]);
  },
  async getItem<T>(key: string) {
    return readItem(key) as T | undefined;
  },
  async setItem<T>(key: string, value: T) {
    localStorage.setItem(
      STORAGE_PREFIX + key,
      typeof value === "string" ? value : JSON.stringify(value, (_, x) => (typeof x === "bigint" ? `${x}n` : x)),
    );
  },
  async removeItem(key: string) {
    localStorage.removeItem(STORAGE_PREFIX + key);
  },
};

// The pairing link while the Safe is being connected: on a phone RainbowKit shows no
// QR code nor its link at all (see SafePairingHelp)
let pairingUri: string | null = null;
const pairingListeners = new Set<() => void>();

function setPairingUri(uri: string | null) {
  pairingUri = uri;
  pairingListeners.forEach((listener) => listener());
}

function subscribePairingUri(listener: () => void) {
  pairingListeners.add(listener);
  return () => {
    pairingListeners.delete(listener);
  };
}

export const useSafePairingUri = () => useSyncExternalStore(subscribePairingUri, () => pairingUri, () => null);

function safeWalletConnectConnector(
  { projectId, walletConnectParameters }: { projectId: string; walletConnectParameters?: RainbowKitWalletConnectParameters },
  walletDetails: WalletDetailsParams,
) {
  return createConnector((config) => {
    const base = walletConnect({
      ...walletConnectParameters,
      projectId,
      // its own WalletConnect core: the page shares one per storage prefix otherwise
      customStoragePrefix: "firm-safe",
      // RainbowKit shows the QR code and copies its link (qrCode.copyLink below)
      showQrModal: false,
      telemetryEnabled: false,
      storage,
    })(config);
    // Nothing of WalletConnect loads until it's used: wagmi's reconnect asks every
    // connector for its provider on each page load, and passes by one without. A use
    // is connecting, or RainbowKit asking for the provider for the QR code's link,
    // before it connects: it asks on its own copy of the connector, with its details
    let isInUse = hasSession();

    return {
      ...base,
      ...walletDetails,
      id: SAFE_WALLETCONNECT_ID,
      name: "Safe",
      async setup() {
        if (hasSession()) await base.setup?.call(this);
      },
      async getProvider(params?: Parameters<typeof base.getProvider>[0]) {
        if ((this as { isRainbowKitConnector?: boolean }).isRainbowKitConnector) isInUse = true;
        return isInUse ? base.getProvider.call(this, params) : undefined;
      },
      async connect(params?: Parameters<typeof base.connect>[0]) {
        isInUse = true;
        // the provider getProvider loads (one per connector)
        const provider = await base.getProvider();
        const onUri = (uri: string) => setPairingUri(uri);
        provider.on("display_uri", onUri);
        try {
          const connection = await base.connect.call(this, params);
          setHasSession(true);
          // the base's own result, whatever its accounts' shape
          return connection as never;
        } finally {
          provider.removeListener("display_uri", onUri);
          setPairingUri(null);
        }
      },
      async disconnect() {
        try {
          await base.disconnect.call(this);
        } finally {
          setHasSession(false);
        }
      },
      async isAuthorized() {
        if (!hasSession()) return false;
        const isAuthorized = await base.isAuthorized.call(this);
        // e.g. its session expired: not loaded again on the next pages
        if (!isAuthorized) setHasSession(false);
        return isAuthorized;
      },
      // ended from Safe{Wallet}'s side too
      async onDisconnect(error?: Error) {
        setHasSession(false);
        return base.onDisconnect.call(this, error);
      },
      // the base's, read when it was spread, is the WalletConnect entry's key
      get requestedChainsStorageKey() {
        return `${SAFE_WALLETCONNECT_ID}.requestedChains` as const;
      },
    };
  });
}

/** The "Safe" of the wallet list: a Safe multisig over the app's own WalletConnect connection. */
export const safeWalletConnectWallet = ({
  projectId,
  walletConnectParameters,
}: {
  projectId: string;
  walletConnectParameters?: RainbowKitWalletConnectParameters;
}): Wallet => {
  // RainbowKit's own Safe logo
  const { iconUrl, iconAccent, iconBackground } = safeWallet();
  return {
    id: SAFE_WALLETCONNECT_ID,
    name: "Safe",
    iconUrl,
    iconAccent,
    iconBackground,
    // opened in Safe{Wallet} as a Safe App, the Safe connects without it: left out
    // of the list (RainbowKit's `hidden` would also move it to the list's end)
    installed: typeof window !== "undefined" && window.parent !== window ? false : undefined,
    downloadUrls: {
      qrCode: "https://safe.global/wallet",
      ios: "https://apps.apple.com/app/id1515759131",
      android: "https://play.google.com/store/apps/details?id=io.gnosis.safe",
      mobile: "https://safe.global/wallet",
    },
    qrCode: {
      getUri: (uri: string) => uri,
      // under the QR code, which the Safe app scans: Safe{Wallet} on the web takes
      // the link pasted (a patch of ours to RainbowKit, see patches/)
      copyLink: { description: "Using Safe{Wallet} on the web?", label: "Copy link", copiedLabel: "Copied" },
      instructions: {
        learnMoreUrl: "https://help.safe.global/",
        steps: [
          {
            step: "install",
            title: "Open your Safe",
            description: "Open your Safe in Safe{Wallet} on the web, or in the Safe mobile app.",
          },
          {
            step: "connect",
            title: "Find WalletConnect",
            description: "In Safe{Wallet}, click the WalletConnect icon at the top. In the Safe app, open WalletConnect.",
          },
          {
            step: "scan",
            title: "Paste the link or scan",
            description: "Paste the link copied from FiRM, or scan the QR code, then approve the connection.",
          },
        ],
      },
    },
    createConnector: (walletDetails) => safeWalletConnectConnector({ projectId, walletConnectParameters }, walletDetails),
  };
};
