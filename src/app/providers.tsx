"use client";

import { useState, useEffect, type ReactNode } from "react";
import { WagmiProvider } from "wagmi";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RainbowKitProvider, darkTheme, lightTheme } from "@rainbow-me/rainbowkit";
import { useTheme } from "next-themes";
import { ThemeProvider } from "next-themes";
import "@rainbow-me/rainbowkit/styles.css";

import { wagmiConfig } from "@/lib/wagmi";
import { SkinProvider } from "@/components/theme/skin-provider";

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
    </RainbowKitProvider>
  );
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: 1,
          },
        },
      }),
  );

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
