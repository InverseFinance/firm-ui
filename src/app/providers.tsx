"use client";

import { useState, useEffect, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { QueryClientProvider } from "@tanstack/react-query";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { useTheme } from "next-themes";
import { ThemeProvider } from "next-themes";
import "@rainbow-me/rainbowkit/styles.css";

import { wagmiConfig } from "@/lib/wagmi";
import { getQueryClient } from "@/lib/query-client";
import { SkinProvider } from "@/components/theme/skin-provider";
import { SafeTxs } from "@/components/layout/safe-txs";
import { SafeAppConnect, SafeAppHint, SafePairingHelp } from "@/components/layout/safe-connect";

function RainbowKitWithTheme({ children }: { children: ReactNode }) {
  const { resolvedTheme } = useTheme();
  // the server renders the default (dark) theme: match it until mounted to avoid a hydration mismatch
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  // the skin's own primary pair, so the connect button reads like the site's buttons
  // (dark text on a light primary, and follows the skin switcher)
  const accent = { accentColor: "var(--primary)", accentColorForeground: "var(--primary-foreground)", borderRadius: "large" as const };
  const theme = mounted && resolvedTheme === "light" ? lightTheme(accent) : darkTheme(accent);
  return (
    <RainbowKitProvider theme={theme} modalSize="compact">
      {children}
      {/* the Safe as the account, when FiRM is opened in Safe{Wallet} */}
      <SafeAppConnect />
      {/* the link to paste in Safe{Wallet} while the wallet list's Safe pairs */}
      <SafePairingHelp />
      {/* a Safe connected another way: FiRM suggested as a Safe App */}
      <SafeAppHint />
      {/* a Safe's transactions, followed until its owners execute them */}
      <SafeTxs />
    </RainbowKitProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  // the page's own client, which lib code outside React shares (see getQueryClient)
  const [queryClient] = useState(getQueryClient);

  return (
    <SkinProvider>
      <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false}>
        <WagmiProvider config={wagmiConfig}>
          <QueryClientProvider client={queryClient}>
            <RainbowKitWithTheme>{children}</RainbowKitWithTheme>
          </QueryClientProvider>
        </WagmiProvider>
      </ThemeProvider>
    </SkinProvider>
  );
}
