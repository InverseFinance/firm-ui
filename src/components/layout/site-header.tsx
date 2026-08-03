"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useTheme } from "next-themes";
import { Moon, Sun, ExternalLink, Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FirmLogo } from "@/components/brand/firm-logo";
import {
  DashboardIcon,
  MarketsIcon,
  CreditsIcon,
  StatsIcon,
  CommunityIcon,
  FaqIcon,
  SecurityIcon,
  DocsIcon,
} from "@/components/brand/nav-icons";
import { SkinSwitcher } from "@/components/theme/skin-switcher";
import { cn } from "@/lib/utils";

const DOCS_URL =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/firm#navigate-firm-documentation";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: DashboardIcon },
  { href: "/markets", label: "Markets", icon: MarketsIcon },
  { href: "/my-credits", label: "Borrowing Credits", icon: CreditsIcon },
  { href: "/stats", label: "Stats", icon: StatsIcon },
  { href: "/community", label: "Community", icon: CommunityIcon },
  { href: "/faq", label: "FAQ", icon: FaqIcon },
  { href: "/security", label: "Security", icon: SecurityIcon },
  { href: DOCS_URL, label: "Docs", icon: DocsIcon, external: true },
];

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label="Toggle theme"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Sun className="hidden size-5 dark:block" />
      <Moon className="block size-5 dark:hidden" />
    </Button>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // close the mobile menu on navigation
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  return (
    <header className="sticky top-0 z-40 border-b border-border/40 bg-background/55 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-3 2xl:gap-4 px-4 sm:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2">
          <FirmLogo height={30} />
          {/* <span className="hidden text-xs text-muted-foreground sm:inline">by Inverse Finance</span> */}
        </Link>

        <nav className="hidden items-center gap-0.5 rounded-full border border-border/40 bg-muted/30 p-1 md:flex lg:gap-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            if (item.external) {
              return (
                <a
                  key={item.href}
                  href={item.href}
                  target="_blank"
                  rel="noreferrer"
                  title={item.label}
                  className="group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground lg:px-3"
                >
                  <Icon className="size-4 shrink-0" />
                  <span className="hidden lg:inline">{item.label}</span>
                  <ExternalLink className="hidden size-3 opacity-60 lg:inline" />
                </a>
              );
            }
            const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-sm font-medium transition-all lg:px-3",
                  active
                    ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span className="hidden lg:inline">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-0 2xl:gap-2">
          <SkinSwitcher />
          <ThemeToggle />
          {/* RainbowKit's connect label is a plain string, so swap it by breakpoint:
              "Connect" on mobile, "Connect Wallet" on sm+ */}
          <div className="sm:hidden">
            <ConnectButton
              label="Connect"
              showBalance={false}
              accountStatus={{ smallScreen: "avatar", largeScreen: "full" }}
              chainStatus="icon"
            />
          </div>
          <div className="hidden sm:block xl:hidden">
            <ConnectButton
              label="Connect"
              showBalance={false}
              accountStatus={{ smallScreen: "avatar" }}
              chainStatus="icon"
            />
          </div>
          <div className="hidden xl:block">
            <ConnectButton
              label="Connect Wallet"
              showBalance={false}
              accountStatus={{ smallScreen: "avatar", largeScreen: "full" }}
              chainStatus="icon"
            />
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="md:hidden"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {open ? <X className="size-5" /> : <Menu className="size-5" />}
          </Button>
        </div>
      </div>

      {/* mobile menu */}
      {open && (
        <nav className="border-t border-border/70 bg-background/95 backdrop-blur-lg md:hidden">
          <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3 sm:px-6">
            {NAV.map((item) => {
              const Icon = item.icon;
              if (item.external) {
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    onClick={() => setOpen(false)}
                    className="group flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    <Icon className="size-4 shrink-0" />
                    {item.label}
                    <ExternalLink className="size-3.5" />
                  </a>
                );
              }
              const active = item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  className={cn(
                    "group flex items-center gap-2.5 rounded-md px-3 py-2.5 text-sm font-medium transition-colors hover:bg-accent",
                    active ? "bg-accent/60 text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
      )}
    </header>
  );
}
