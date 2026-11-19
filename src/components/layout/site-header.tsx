"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount } from "wagmi";
import { useTheme } from "next-themes";
import { Moon, Sun, ExternalLink, Menu, X, ChevronDown, AlertTriangle, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FirmLogo } from "@/components/brand/firm-logo";
import { ErrorBoundary } from "@/components/layout/error-boundary";
import { useSafeAccount } from "@/lib/safe";
import {
  DashboardIcon,
  MarketsIcon,
  CreditsIcon,
  StatsIcon,
  ComparatorIcon,
  CommunityIcon,
  FaqIcon,
  SecurityIcon,
  DocsIcon,
  EarnIcon,
  DaoIcon,
  BorrowIcon,
  MoreIcon,
  type NavIconProps,
} from "@/components/brand/nav-icons";
import { SkinSwitcher } from "@/components/theme/skin-switcher";
import { useDolaStaking } from "@/hooks/use-dola-staking";
import { useJdolaStaking } from "@/hooks/use-jdola";
import { useInvStaking } from "@/hooks/use-inv-staking";
import { formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

const DOCS_URL =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/firm#navigate-firm-documentation";
const SDOLA_URL = "https://earn.inverse.finance";
const DAO_URL = "https://dao.inverse.finance/governance";
const MONOLITH_URL = "https://app.monolith.market/1/coin/v1-0";
const SDOLA_LOGO = "https://www.inverse.finance/assets/sDOLAx128.png";
const JRDOLA_LOGO = "https://www.inverse.finance/assets/jrDOLA.png";
const SINV_LOGO = "https://www.inverse.finance/assets/sINVx128.png";

type NavIcon = (p: NavIconProps) => React.ReactElement;
type NavLink = {
  href: string;
  label: string;
  /** line-art animated icon; token entries use `logo` instead */
  icon?: NavIcon;
  logo?: string;
  /** muted one-liner, submenus only */
  description?: string;
  /** shows the token's live APY alongside the label */
  apy?: "sdola" | "jrdola" | "sinv";
  external?: boolean;
};
type NavGroup = { label: string; icon: NavIcon; items: NavLink[] };
type NavEntry = NavLink | NavGroup;

const isGroup = (e: NavEntry): e is NavGroup => "items" in e;

const NAV: NavEntry[] = [
  { href: "/dashboard", label: "Dashboard", icon: DashboardIcon },
  { href: "/markets", label: "Markets", icon: MarketsIcon },
  { href: "/my-credits", label: "Borrowing Credits", icon: CreditsIcon },
  {
    label: "Earn",
    icon: EarnIcon,
    items: [
      {
        href: SDOLA_URL,
        label: "sDOLA",
        logo: SDOLA_LOGO,
        description: "Yield-bearing stablecoin",
        apy: "sdola",
        external: true,
      },
      {
        href: "/jrdola",
        label: "jrDOLA",
        logo: JRDOLA_LOGO,
        description: "High-yield junior tranche",
        apy: "jrdola",
      },
      {
        // the INV page, on its sINV staking tab
        href: "/inv#sinv",
        label: "sINV",
        logo: SINV_LOGO,
        description: "Staked INV earning DBR",
        apy: "sinv",
      },
    ],
  },
  {
    label: "More",
    icon: MoreIcon,
    items: [
      { href: "/stats", label: "Stats", icon: StatsIcon },
      { href: "/comparator", label: "Rate Comparator", icon: ComparatorIcon },
      { href: "/community", label: "Community", icon: CommunityIcon },
      { href: "/faq", label: "FAQ", icon: FaqIcon },
      { href: "/security", label: "Security", icon: SecurityIcon },
      { href: MONOLITH_URL, label: "Borrow with sINV", icon: BorrowIcon, external: true },
      { href: DAO_URL, label: "Inverse DAO", icon: DaoIcon, external: true },
      { href: DOCS_URL, label: "Docs", icon: DocsIcon, external: true },
    ],
  },
];

const isActive = (pathname: string, item: NavLink) => {
  if (item.external) return false;
  // a link to a tab (/inv#sinv) is active anywhere on its page
  const path = item.href.split("#")[0];
  return path === "/" ? pathname === "/" : pathname.startsWith(path);
};

function ApyPill({ value }: { value: number }) {
  if (!(value > 0)) return null;
  return (
    <span className="ml-auto shrink-0 whitespace-nowrap rounded-full bg-success/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-success">
      {formatPercent(value)}
    </span>
  );
}

// One component per source so the hooks stay unconditional. These only mount
// once a menu is open, so no page pays for the fetch until it's needed.
function SDolaApy() {
  const { apy, projectedApy } = useDolaStaking();
  return <ApyPill value={apy > 0 ? apy : projectedApy} />;
}

function JrDolaApy() {
  const { totalApy } = useJdolaStaking();
  return <ApyPill value={totalApy} />;
}

function SInvApy() {
  const { apy, projectedApy } = useInvStaking();
  return <ApyPill value={apy > 0 ? apy : projectedApy} />;
}

const APY_PILLS = { sdola: SDolaApy, jrdola: JrDolaApy, sinv: SInvApy };

/** Live APY for the token entries in the Earn menu: an extra, so a failure just hides it. */
function NavApy({ item }: { item: NavLink }) {
  const Pill = item.apy && APY_PILLS[item.apy];
  if (!Pill) return null;
  return (
    <ErrorBoundary name={`${item.label} APY`} variant="hidden">
      <Pill />
    </ErrorBoundary>
  );
}

/** Leading glyph for a nav entry: a token logo when it has one, else its animated icon. */
function NavGlyph({ item }: { item: NavLink }) {
  if (item.logo) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={item.logo}
        alt=""
        width={20}
        height={20}
        className="size-5 shrink-0 rounded-full bg-secondary object-contain ring-1 ring-border/60"
      />
    );
  }
  const Icon = item.icon!;
  return <Icon className="size-4 shrink-0" />;
}

/** Desktop nav pill for a top-level destination. */
function NavPill({ item, pathname }: { item: NavLink; pathname: string }) {
  const shared =
    "group inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-sm font-medium transition-all lg:px-3";

  if (item.external) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noreferrer"
        title={item.label}
        className={cn(shared, "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}
      >
        <NavGlyph item={item} />
        <span className="hidden lg:inline">{item.label}</span>
        <ExternalLink className="hidden size-3 opacity-60 lg:inline" />
      </a>
    );
  }

  const active = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      title={item.label}
      aria-current={active ? "page" : undefined}
      className={cn(
        shared,
        active
          ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <NavGlyph item={item} />
      <span className="hidden lg:inline">{item.label}</span>
    </Link>
  );
}

/**
 * Hover-to-open for a menu, mouse only. Touch and pen fall through to Radix's
 * own tap-to-open, so tablets keep working; the close is delayed so crossing the
 * gap between trigger and panel doesn't dismiss it.
 */
function useHoverMenu() {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // hover-driven closes shouldn't yank focus back to the trigger
  const closedByHover = useRef(false);

  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);

  const onPointerEnter = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clear();
    closedByHover.current = false;
    setOpen(true);
  };
  const onPointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    clear();
    timer.current = setTimeout(() => {
      closedByHover.current = true;
      setOpen(false);
    }, 140);
  };

  return {
    open,
    onOpenChange: (v: boolean) => {
      clear();
      closedByHover.current = false;
      setOpen(v);
    },
    hoverProps: { onPointerEnter, onPointerLeave },
    // hover owns the state on mouse, so swallow the trigger's click-to-toggle
    // (Radix skips its own handler once the event is default-prevented)
    onTriggerPointerDown: (e: React.PointerEvent) => {
      if (e.pointerType === "mouse") e.preventDefault();
    },
    onCloseAutoFocus: (e: Event) => {
      if (closedByHover.current) e.preventDefault();
    },
  };
}

/** Desktop nav pill that opens a submenu. Reads active when one of its items is. */
function NavDropdown({ group, pathname }: { group: NavGroup; pathname: string }) {
  const Icon = group.icon;
  const active = group.items.some((i) => isActive(pathname, i));
  const menu = useHoverMenu();

  return (
    // non-modal: a hovered nav menu must not lock pointer events on the page
    <DropdownMenu open={menu.open} onOpenChange={menu.onOpenChange} modal={false}>
      <DropdownMenuTrigger
        title={group.label}
        onPointerDown={menu.onTriggerPointerDown}
        {...menu.hoverProps}
        className={cn(
          "group inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-sm font-medium outline-none transition-all lg:px-3",
          "focus-visible:ring-2 focus-visible:ring-ring/60",
          active
            ? "bg-background text-foreground shadow-sm ring-1 ring-border/50"
            : "text-muted-foreground hover:bg-accent/60 hover:text-foreground data-[state=open]:bg-accent/60 data-[state=open]:text-foreground",
        )}
      >
        <Icon className="size-4 shrink-0" />
        <span className="hidden lg:inline">{group.label}</span>
        <ChevronDown className="size-3 opacity-60 transition-transform group-data-[state=open]:rotate-180" />
      </DropdownMenuTrigger>

      <DropdownMenuContent {...menu.hoverProps} onCloseAutoFocus={menu.onCloseAutoFocus}>
        {group.items.map((item) => {
          const itemActive = isActive(pathname, item);
          // `group` on each item so the icons keep their hover animations
          const inner = (
            <>
              <NavGlyph item={item} />
              <span className="flex min-w-0 flex-col">
                <span className="flex items-center gap-1.5">
                  {item.label}
                  {item.external && <ExternalLink className="size-3 opacity-60" />}
                </span>
                {item.description && (
                  <span className="text-xs font-normal text-muted-foreground">{item.description}</span>
                )}
              </span>
              <NavApy item={item} />
            </>
          );
          return (
            <DropdownMenuItem
              key={item.href}
              asChild
              className={cn("group", itemActive && "bg-accent/60 text-foreground")}
            >
              {item.external ? (
                <a href={item.href} target="_blank" rel="noreferrer">
                  {inner}
                </a>
              ) : (
                <Link href={item.href} aria-current={itemActive ? "page" : undefined}>
                  {inner}
                </Link>
              )}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One row of the mobile menu; `indented` marks it as sitting under a group heading. */
function MobileNavLink({
  item,
  pathname,
  onNavigate,
  indented,
}: {
  item: NavLink;
  pathname: string;
  onNavigate: () => void;
  indented?: boolean;
}) {
  const shared = cn(
    "group flex items-center gap-2.5 rounded-md py-2.5 text-sm font-medium transition-colors hover:bg-accent",
    indented ? "pl-6 pr-3" : "px-3",
  );
  const inner = (
    <>
      <NavGlyph item={item} />
      <span className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5">
          {item.label}
          {item.external && <ExternalLink className="size-3.5" />}
        </span>
        {item.description && (
          <span className="text-xs font-normal text-muted-foreground">{item.description}</span>
        )}
      </span>
      <NavApy item={item} />
    </>
  );

  if (item.external) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noreferrer"
        onClick={onNavigate}
        className={cn(shared, "text-muted-foreground hover:text-foreground")}
      >
        {inner}
      </a>
    );
  }

  const active = isActive(pathname, item);
  return (
    <Link
      href={item.href}
      onClick={onNavigate}
      className={cn(
        shared,
        active ? "bg-accent/60 text-foreground" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {inner}
    </Link>
  );
}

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

/** Beside the wallet button, for a Safe: its transactions wait for its owners (see SafeTxs). */
function SafeBadge() {
  const { address } = useAccount();
  const { safe } = useSafeAccount(address);
  if (!safe) return null;
  return (
    <span
      className="mr-1 flex items-center text-primary"
      title={`Safe multisig: ${safe.threshold} signature${safe.threshold > 1 ? "s" : ""} per transaction`}
    >
      <ShieldCheck className="size-4" />
    </span>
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
          {NAV.map((entry) =>
            isGroup(entry) ? (
              <NavDropdown key={entry.label} group={entry} pathname={pathname} />
            ) : (
              <NavPill key={entry.href} item={entry} pathname={pathname} />
            ),
          )}
        </nav>

        <div className="ml-auto flex items-center gap-0 2xl:gap-2">
          <SkinSwitcher />
          <ThemeToggle />
          {/* the wallet state lives outside the button, so a reload is the reliable way back */}
          <ErrorBoundary
            name="Wallet button"
            fallback={
              <Button
                variant="outline"
                size="sm"
                className="text-destructive"
                title="The wallet button hit an error, reload the page to bring it back"
                onClick={() => window.location.reload()}
              >
                <AlertTriangle /> Reload
              </Button>
            }
          >
            <SafeBadge />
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
            <div className="hidden sm:block">
              <ConnectButton
                label="Connect Wallet"
                showBalance={false}
                accountStatus={{ smallScreen: "avatar", largeScreen: "full" }}
                chainStatus="icon"
              />
            </div>
          </ErrorBoundary>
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
          {/* groups become labelled sections rather than nested menus — no extra taps */}
          <div className="mx-auto flex max-w-7xl flex-col gap-1 px-4 py-3 sm:px-6">
            {NAV.map((entry) =>
              isGroup(entry) ? (
                <div key={entry.label} className="mt-1 flex flex-col gap-1">
                  <div className="flex items-center gap-2 px-3 pb-0.5 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    <entry.icon className="size-3.5 shrink-0" />
                    {entry.label}
                  </div>
                  {entry.items.map((item) => (
                    <MobileNavLink
                      key={item.href}
                      item={item}
                      pathname={pathname}
                      onNavigate={() => setOpen(false)}
                      indented
                    />
                  ))}
                </div>
              ) : (
                <MobileNavLink
                  key={entry.href}
                  item={entry}
                  pathname={pathname}
                  onNavigate={() => setOpen(false)}
                />
              ),
            )}
          </div>
        </nav>
      )}
    </header>
  );
}
