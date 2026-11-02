"use client";

// The bits a compared rate is drawn with: protocol logos and names, the borrowed
// stablecoin, the collateral, and the rate type.
import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { AssetIcon } from "@/components/markets/asset-icon";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FIRM, MULTIPLE, type ComparedRate } from "@/hooks/use-rate-comparator";
import { cn } from "@/lib/utils";
import type { FirmMarket } from "@/types/firm";

const llamaProtocolIcon = (slug: string) => `https://icons.llamao.fi/icons/protocols/${slug}?w=48&h=48`;

// FiRM wears the INV logo, the token that governs it
const FIRM_LOGO = "/tokens/inv.jpeg";

// in the order the filters list them; protocols the API adds later follow.
// `inset` pads a bare mark, as opposed to a round icon, inside its disc.
const PROTOCOLS: Record<string, { name: string; logo?: string; inset?: boolean }> = {
  "Aave-V3": { name: "Aave V3", logo: llamaProtocolIcon("aave-v3") },
  Compound: { name: "Compound", logo: llamaProtocolIcon("compound") },
  Spark: { name: "Spark", logo: llamaProtocolIcon("spark") },
  Curve: { name: "Curve", logo: llamaProtocolIcon("curve") },
  Frax: { name: "Fraxlend", logo: llamaProtocolIcon("frax") },
  Fluid: { name: "Fluid", logo: llamaProtocolIcon("fluid") },
  Silo: { name: "Silo", logo: llamaProtocolIcon("silo") },
  Monolith: { name: "Monolith", logo: "https://dev.monolith.market/brand/logo/monolith-mark.svg", inset: true },
};

export const protocolName = (project: string) => PROTOCOLS[project]?.name ?? project.replace(/-/g, " ");

const PROTOCOL_ORDER = Object.keys(PROTOCOLS);
export const byProtocolOrder = (a: string, b: string) => {
  const ia = PROTOCOL_ORDER.indexOf(a);
  const ib = PROTOCOL_ORDER.indexOf(b);
  if (ia === -1 && ib === -1) return a.localeCompare(b);
  return ia === -1 ? 1 : ib === -1 ? -1 : ia - ib;
};

const resolveImage = (src?: string) => (src?.startsWith("/") ? `https://www.inverse.finance${src}` : src);

/** A protocol's logo, or its initial when there's none (or it fails to load). */
export function ProtocolLogo({ project, size = 20 }: { project: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const protocol = PROTOCOLS[project];
  const logo = project === FIRM ? FIRM_LOGO : protocol?.logo;
  if (!logo || failed) {
    return (
      <span
        aria-hidden
        className="flex shrink-0 items-center justify-center rounded-full bg-secondary font-semibold text-muted-foreground"
        style={{ width: size, height: size, fontSize: size * 0.5 }}
      >
        {protocolName(project).charAt(0)}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logo}
      alt=""
      width={size}
      height={size}
      onError={() => setFailed(true)}
      className="shrink-0 rounded-full bg-secondary object-contain"
      style={{ width: size, height: size, padding: protocol?.inset ? size * 0.2 : undefined }}
    />
  );
}

/** Logo and name, linking to where the rate can be taken (FiRM's own markets in-app). */
export function ProtocolCell({ rate }: { rate: ComparedRate }) {
  const label = (
    <>
      <ProtocolLogo project={rate.project} />
      <span className={cn("font-medium", rate.project === FIRM && "text-primary")}>{protocolName(rate.project)}</span>
    </>
  );
  if (!rate.link) return <span className="flex items-center gap-2.5">{label}</span>;
  const className = "group/link inline-flex items-center gap-2.5 hover:text-primary";
  return rate.link.startsWith("/") ? (
    <Link href={rate.link} className={className}>
      {label}
    </Link>
  ) : (
    <a href={rate.link} target="_blank" rel="noreferrer" className={className}>
      {label}
      <ArrowUpRight className="size-3.5 text-muted-foreground transition-colors group-hover/link:text-primary" />
    </a>
  );
}

export function StablecoinCell({ rate }: { rate: ComparedRate }) {
  const src = resolveImage(rate.image);
  return (
    <span className="flex items-center gap-2">
      {src && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" width={18} height={18} className="size-[18px] shrink-0 rounded-full bg-secondary object-contain" />
      )}
      {rate.borrowToken}
    </span>
  );
}

/** A collateral symbol, with the FiRM market's icon when FiRM lists it. */
export function CollateralLabel({ symbol, market }: { symbol: string; market?: FirmMarket }) {
  return (
    <span className="flex items-center gap-2">
      {market && <AssetIcon market={market} size={18} />}
      {symbol}
    </span>
  );
}

/**
 * The collateral a rate is quoted for. A pooled market reads "Multiple" with
 * its collaterals in a tooltip, or as the collateral being filtered on.
 */
export function CollateralCell({
  rate,
  accepted,
  filter,
  marketFor,
}: {
  rate: ComparedRate;
  /** what the rate's pooled market accepts */
  accepted: string[];
  /** the collateral the table is filtered on */
  filter: string | null;
  marketFor: (symbol: string) => FirmMarket | undefined;
}) {
  if (rate.collateral !== MULTIPLE) {
    return <CollateralLabel symbol={rate.collateral} market={marketFor(rate.collateral)} />;
  }
  if (filter) return <CollateralLabel symbol={filter} market={marketFor(filter)} />;
  const hint =
    rate.project === FIRM
      ? `${accepted.length} collaterals, each in its own isolated market, all at the same fixed rate.`
      : accepted.length
        ? `One pooled market accepting ${accepted.join(", ")}.`
        : "One pooled market accepting several collaterals.";
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="cursor-help underline decoration-muted-foreground/50 decoration-dotted underline-offset-4"
        >
          {MULTIPLE}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-[17rem]">
        <p className="text-xs leading-relaxed">{hint}</p>
      </TooltipContent>
    </Tooltip>
  );
}

export function RateTypeBadge({ type }: { type: ComparedRate["type"] }) {
  return type === "fixed" ? <Badge variant="success">Fixed</Badge> : <Badge variant="warning">Variable</Badge>;
}
