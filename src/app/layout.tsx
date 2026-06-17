import type { Metadata } from "next";
import { Geist, Geist_Mono, JetBrains_Mono, Sora } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { Providers } from "./providers";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import { NewsBanner } from "@/components/layout/news-banner";
import { AnimeDecor } from "@/components/theme/anime-decor";
import "./globals.css";

// Apply the saved skin before paint to avoid a flash of the default palette.
const SKIN_INIT = `try{var s=localStorage.getItem('firm-skin');if(s)document.documentElement.dataset.skin=s;}catch(e){}`;

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });
// Skin-specific display fonts (Terminal / Aurora)
const jetbrainsMono = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });
const sora = Sora({ variable: "--font-sora", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "FiRM — Fixed-Rate Markets by Inverse Finance",
  description:
    "Borrow DOLA at a fixed rate against your favorite collateral. Isolated, safety-first lending on FiRM.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: SKIN_INIT }} />
      </head>
      <body
        className={`${geistSans.variable} ${geistMono.variable} ${jetbrainsMono.variable} ${sora.variable} font-sans antialiased`}
      >
        <Providers>
          <div className="relative flex min-h-dvh flex-col">
            <SiteHeader />
            <NewsBanner />
            <main className="flex-1">{children}</main>
            <SiteFooter />
          </div>
          <AnimeDecor />
          <Toaster richColors closeButton position="bottom-right" />
        </Providers>
      </body>
    </html>
  );
}
