import type { Metadata } from "next";
import { Geist, Geist_Mono, JetBrains_Mono, Sora } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { Providers } from "./providers";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { NewsBanner } from "@/components/layout/news-banner";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { MonolithStakeModal } from "@/components/markets/monolith-stake-modal";
import { ClaimFlowModal } from "@/components/markets/claim-flow-modal";
import { PoaModal } from "@/components/layout/poa-modal";
import { FeedbackWidget } from "@/components/feedback/feedback-widget";
import { ExitFeedbackModal } from "@/components/feedback/exit-feedback-modal";
import "./globals.css";

// Apply the saved skin before paint to avoid a flash of the default palette.
const SKIN_INIT = `try{var s=localStorage.getItem('firm-skin');if(s)document.documentElement.dataset.skin=s;}catch(e){}`;

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Skin-specific display fonts (Terminal / Aurora)
const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });
const sora = Sora({ variable: "--font-sora", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://firm.inverse.finance"),
  title: {
    default: "FiRM — Fixed-Rate DeFi Borrowing by Inverse Finance",
    template: "%s | FiRM",
  },
  description:
    "Borrow the DOLA stablecoin at a fixed rate against your favorite collateral. Isolated, safety-first by Inverse Finance.",
  applicationName: "FiRM",
  keywords: [
    "FiRM",
    "Inverse Finance",
    "fixed rate borrowing",
    "DeFi lending",
    "DOLA stablecoin",
    "DBR",
    "DOLA Borrowing Right",
    "crypto loans",
    "borrow against ETH",
    "leverage looping",
    "sDOLA",
    "INV",
    "isolated lending markets",
  ],
  authors: [{ name: "Inverse Finance" }],
  category: "finance",
  openGraph: {
    type: "website",
    siteName: "FiRM by Inverse Finance",
    title: "FiRM — Fixed-Rate Borrowing",
    description:
      "Borrow at a fixed rate and leverage your yield. FiRM is the top DeFi protocol for fixed-rate loans.",
  },
  twitter: {
    card: "summary_large_image",
    site: "@InverseFinance",
    title: "FiRM — Fixed-Rate Borrowing",
    description:
      "Borrow at a fixed rate and leverage your yield. FiRM is the top DeFi protocol for fixed-rate loans.",
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <link rel="apple-touch-icon" href="https://inverse.finance/assets/apple-touch.png" />
        <link rel="icon" type="image/png" href="https://www.inverse.finance/assets/v2/dola-small.png"></link>
        <script dangerouslySetInnerHTML={{ __html: SKIN_INIT }} />
         <script
            async
            src={`https://www.googletagmanager.com/gtag/js?id=G-V1XZ2H8MQH`}
          />
          <script
            dangerouslySetInnerHTML={{
              __html: `
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-V1XZ2H8MQH', {
              page_path: window.location.pathname,
            });
          `,
            }}
          />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${jetbrainsMono.variable} ${sora.variable} font-sans antialiased`}
      >
        <Providers>
          <div className="relative flex min-h-dvh flex-col">
            <SiteHeader />
            {/* live promos are extras: a crash hides the banner, not the app */}
            <ErrorBoundary name="News banner" variant="hidden">
              <NewsBanner />
            </ErrorBoundary>
            <main className="flex-1">{children}</main>
            <SiteFooter />
          </div>
          <Toaster richColors closeButton position="bottom-right" />
          {/* opened after a claim pays SWAN, from any page with a rewards card */}
          <ErrorBoundary name="Monolith stake offer" variant="hidden">
            <MonolithStakeModal />
          </ErrorBoundary>
          {/* a first claim through the claim helper: its authorization, then the claim */}
          <ErrorBoundary name="Claim steps" variant="hidden">
            <ClaimFlowModal />
          </ErrorBoundary>
          {/* the terms a wallet signs before it enters its first position, as on inverse-web */}
          <ErrorBoundary name="Proof of agreement" variant="hidden">
            <PoaModal />
          </ErrorBoundary>
          {/* the Feedback tab on the right edge, and the question to a borrower who left a market */}
          <ErrorBoundary name="Feedback tab" variant="hidden">
            <FeedbackWidget />
          </ErrorBoundary>
          <ErrorBoundary name="Exit question" variant="hidden">
            <ExitFeedbackModal />
          </ErrorBoundary>
        </Providers>
      </body>
    </html>
  );
}
