"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useAccount } from "wagmi";
import { Search, ChevronRight, Flame, ArrowDown, ArrowUp, ChevronsUpDown, Wallet, AlertTriangle, Info } from "lucide-react";
import { useMarkets, useDbrPrice } from "@/hooks/use-markets";
import { useFirmTvl } from "@/hooks/use-firm-stats";
import { usePortfolio, type PortfolioPosition } from "@/hooks/use-portfolio";
import { useCollateralBalances } from "@/hooks/use-token-balance";
import { useAccountDbr } from "@/hooks/use-account-position";
import {
  isBtcOrEth,
  isCurveConvex,
  isLpMarket,
  isStableMarket,
} from "@/lib/markets";
import {
  activeMerklBorrowApr,
  marketNetApy,
  marketSupplyApy,
  theoreticalMaxLeverage,
  estimatedLeverage,
  getRiskLevel,
  RISK_COLORS,
} from "@/lib/firm-math";
import type { FirmMarket } from "@/types/firm";
import { AssetIcon } from "@/components/markets/asset-icon";
import { InfoTip } from "@/components/markets/info-tip";
import { PointsBadge } from "@/components/markets/points-badge";
import { MerklBadge } from "@/components/markets/merkl-badge";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { formatDollar, formatLeverage, formatPercent, shortenNumber } from "@/lib/format";
import { YieldBreakdownDialog, DbrRefPriceDialog, buildYieldRows, useDbrRefPrice } from "@/components/markets/yield-breakdown-dialog";

type CategoryKey =
  | "stableLev"
  | "volatileLev"
  | "all"
  | "btceth"
  | "stables"
  | "compounding"
  | "claimable"
  | "merkl"
  | "crvcvx";

// "stable side" = stablecoins + any LP (the lower-volatility collateral)
const isStableSide = (m: FirmMarket) => isStableMarket(m) || isLpMarket(m);
const isLeveragable = (m: FirmMarket) => !m.borrowPaused && !m.isLeverageComingSoon;

const CATEGORIES: { key: CategoryKey; label: string; match: (m: FirmMarket) => boolean }[] = [
  { key: "stableLev", label: "Stable leverage", match: (m) => isLeveragable(m) && isStableSide(m) },
  { key: "volatileLev", label: "Volatile leverage", match: (m) => isLeveragable(m) && !isStableSide(m) },
  { key: "all", label: "All", match: () => true },
  { key: "btceth", label: "BTC / ETH", match: isBtcOrEth },
  { key: "stables", label: "Stables / LPs", match: isStableSide },
  { key: "compounding", label: "Compounding", match: (m) => !m.hasClaimableRewards && m.supplyApy > 0 },
  { key: "claimable", label: "Claimable Yield", match: (m) => !!m.hasClaimableRewards },
  { key: "merkl", label: "Borrow Rewards", match: (m) => activeMerklBorrowApr(m) > 0 },
  { key: "crvcvx", label: "Curve / Convex", match: isCurveConvex },
];

function HeaderCell({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("text-xs font-medium uppercase tracking-wide text-muted-foreground", className)}>
      {children}
    </div>
  );
}

type MarketSortKey = "market" | "cf" | "tvl" | "debt" | "available" | "underlyingApy" | "yield" | "dolaLiquidity";
type PositionSortKey = "market" | "deposits" | "debt" | "borrowLimit" | "leverage" | "netEquityApy";

/** SortHeader plus the ⓘ that explains the column. */
function PositionHeader<K extends string>({
  label,
  hint,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  hint: string;
  sortKey: K;
  sort: { key: K; dir: "asc" | "desc" } | null;
  onSort: (k: K) => void;
  className?: string;
}) {
  return (
    <span className="flex min-w-0 items-center gap-1">
      <SortHeader label={label} sortKey={sortKey} sort={sort} onSort={onSort} className={className} />
      <InfoTip label={label} hint={hint} />
    </span>
  );
}

function SortHeader<K extends string>({
  label,
  sortKey,
  sort,
  onSort,
  className,
}: {
  label: string;
  sortKey: K;
  sort: { key: K; dir: "asc" | "desc" } | null;
  onSort: (k: K) => void;
  className?: string;
}) {
  const active = sort?.key === sortKey;
  return (
    <button
      type="button"
      onClick={() => onSort(sortKey)}
      className={cn(
        "flex items-center justify-start gap-1 text-left text-xs font-medium uppercase tracking-wide text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {label}
      {active ? (
        sort!.dir === "asc" ? (
          <ArrowUp className="size-3 text-primary" />
        ) : (
          <ArrowDown className="size-3 text-primary" />
        )
      ) : (
        <ChevronsUpDown className="size-3 opacity-40" />
      )}
    </button>
  );
}

const MARKET_INFOS: Record<string, { name: string; fullname: string; description: string; getLink: string }> = {
  INV: { name: "INV", fullname: "Inverse DAO", description: "The Governance token of the Inverse Finance DAO, staking it prevents from being diluted if new tokens are minted and the stakers also get real-yield with DBR rewards.", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0x41d5d79431a913c4ae7d69a668ecdfe5ff9dfb68" },
  WETH: { name: "WETH", fullname: "Wrapped ETH", description: "In this market you can use ETH or Wrapped ETH", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2" },
  sFRAX: { name: "sFRAX", fullname: "Staked FRAX", description: "sFRAX is an ERC4626 staking vault that distributes part of the Frax Protocol yield weekly to stakers denominated in FRAX stablecoins.", getLink: "https://app.frax.finance/sfrax/stake" },
  DAI: { name: "DAI", fullname: "Dai Stablecoin", description: "When DAI is deposited on FiRM it is automatically staked in the DAI Savings Rate contract to benefit from the yield, the staked version of DAI is known as sDAI.", getLink: "https://app.spark.fi/" },
  CVX: { name: "CVX", fullname: "Convex Token", description: "CVX is the native platform token for Convex Finance", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0x4e3fbd56cd56c3e72c1403e103b45db9da5b9d2b" },
  cvxCRV: { name: "cvxCRV", fullname: "Convex CRV", description: "Stake the CRV token to get cvxCRV, when deposited on FiRM you still get all the rewards of cvxCRV", getLink: "https://curve.convexfinance.com/stake" },
  cvxFXS: { name: "cvxFXS", fullname: "Convex FXS", description: "Stake the FXS (Frax Share token) to get cvxFXS, when deposited on FiRM you still get all the rewards of cvxFXS", getLink: "https://frax.convexfinance.com/stake" },
  CRV: { name: "CRV", fullname: "Curve Token", description: "CRV is the native platform token for Curve Finance", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0xd533a949740bb3306d119cc777fa900ba034cd52" },
  stETH: { name: "stETH", fullname: "Staked ETH", description: "Liquid staked ETH by Lido, rebasing token", getLink: "https://stake.lido.fi/" },
  wstETH: { name: "wstETH", fullname: "Wrapped Staked ETH", description: "Wrapped version of stETH with no rebasing", getLink: "https://stake.lido.fi/wrap" },
  "st-yETH": { name: "st-yETH", fullname: "Staked yETH", description: "Staked version of yETH, a user-governed liquidity pool token consisting of various Ethereum Liquid Staking Derivatives (LSTs), by Yearn", getLink: "https://yeth.yearn.fi/" },
  "st-yCRV": { name: "st-yCRV", fullname: "Staked yCRV", description: "Staked version of yCRV, which is Yearn's veCRV yLocker product. It is designed to tokenize the different benefits of a veCRV position in a simple, user-friendly way", getLink: "https://ycrv.yearn.fi/app/deposit" },
  WBTC: { name: "WBTC", fullname: "Wrapped Bitcoin", description: 'Wrapped "There is no second best"', getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0x2260fac5e5542a773aa44fbcfedf7c193bc2c599" },
  gOHM: { name: "gOHM", fullname: "Governance OHM", description: "gOHM, or Governance OHM, is an ERC-20 token used for proposing upgrades to Olympus protocol. gOHM can be obtained by wrapping OHM.", getLink: "https://app.olympusdao.finance/#/my-balances" },
  COMP: { name: "COMP", fullname: "Compound Finance", description: "COMP is the native platform token for Compound Finance, when depositing COMP on FiRM you keep your Governance Rights thanks to the Personal Collateral Escrow design.", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&tab=swap&to=0xc00e94cb662c3520282e6f5717214004a7f26888" },
  sUSDe: { name: "sUSDe", fullname: "Staked sUSDe", description: "sUSDe is staked USDe which is a synthetic stablecoin by Ethena, backed with crypto assets and corresponding short futures positions.", getLink: "https://app.ethena.fi/stake" },
  cbBTC: { name: "cbBTC", fullname: "Coinbase Wrapped Bitcoin", description: "Coinbase Wrapped BTC is a token backed 1:1 by native Bitcoin held by Coinbase, seamlessly compatible with DeFi applications.", getLink: "https://swap.defillama.com/?chain=ethereum&from=0x865377367054516e17014ccded1e7d814edc9ce4&to=0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf" },
};

function getMarketInfos(market: FirmMarket) {
  const info = MARKET_INFOS[market.name];
  if (info) return info;
  const symbol = market.underlying?.symbol || market.name;
  const isPT = symbol.startsWith("PT-");
  const isLP = market.underlying?.isLP;
  const prefix = isPT ? "Pendle - " : "";
  const suffix = isLP ? "" : " LP";
  return {
    name: market.name,
    fullname: `${prefix}${market.underlying.name}${suffix}`,
    description: market.underlying.isLP ?
      (market.underlying.isYearnV2LP ?
        `The Yearn Vault for the Curve ${market.underlyingSymbol} LP, the yearn vault auto-compounds the rewards of the LP increasing the vault token price`
        : `The LP token for the ${market.underlyingSymbol} pool on Curve, when deposited on FiRM the LP token will be then deposited into ${market.isStakedaoStrategy ? 'Stakedao' : 'Convex'} to earn claimable rewards`)
      : isPT ? `The Principal Token for the Pendle ${market.name} that is a fixed yield asset thanks to Pendle's split of yield-bearing assets into Principal and Yield tokens` : "",
    getLink: market.underlying?.link || "",
  };
}

/** Info icon with a tooltip showing market description and a link to get the underlying. */
function MarketInfoTip({ market }: { market: FirmMarket }) {
  const info = getMarketInfos(market);
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={(e) => e.preventDefault()}
            className="rounded-full p-0.5 text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground"
          >
            <Info className="size-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs p-0">
          <div className="space-y-2 px-3.5 py-3">
            <p className="text-xl font-semibold text-foreground">{info.fullname}</p>
            {info.description && <p className="text-[14px] leading-relaxed text-muted-foreground">{info.description}</p>}
            {info.getLink && (
              <a
                href={info.getLink}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="underline text-lg font-bold inline-block text-primary"
              >
                Get {info.name}
              </a>
            )}
          </div>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** Theme-inverted floating pill showing the wallet balance of a market's collateral. */
function WalletBalancePill({ market, balance }: { market: FirmMarket; balance: number }) {
  const symbol = market.underlying?.symbol || market.collateralSymbol || market.name;
  const usd = balance * (market.price || 0);
  // hide dust: only surface holdings worth at least $1 at the oracle price
  if (!(usd >= 1)) return null;
  return (
    <span
      title={`You hold ${balance} ${symbol}${usd > 0 ? ` (${formatDollar(usd, 2)})` : ""} in your wallet`}
      className="pointer-events-auto ml-auto inline-flex min-w-0 items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-semibold text-background shadow-sm ring-1 ring-background/10"
    >
      <Wallet className="size-3 shrink-0" />
      <span className="truncate">
        {shortenNumber(balance, 2)} {symbol}
      </span>
    </span>
  );
}

/**
 * Pills that straddle a row's top edge: the borrow-reward pill on the left, the
 * wallet balance on the right.
 *
 * One flex row rather than two absolutes — side by side they overflowed into
 * each other on a phone once the collateral symbol was long, and here the wallet
 * pill truncates instead. `ml-auto` on that pill keeps it right-aligned when the
 * reward pill isn't there.
 */
function RowTopPills({
  market,
  walletBalance,
  dbrPriceUsd,
}: {
  market: FirmMarket;
  walletBalance: number;
  dbrPriceUsd: number;
}) {
  return (
    <span className="pointer-events-none absolute -top-2 left-3 right-3 z-10 flex items-center gap-2">
      <MerklBadge market={market} dbrPriceUsd={dbrPriceUsd} className="pointer-events-auto shrink-0" />
      <WalletBalancePill market={market} balance={walletBalance} />
    </span>
  );
}

// Desktop column template. Leverage views drop the C.F column entirely; the
// others place a narrow C.F column just left of the Underlying APY column.
const marketGrid = (lev: boolean) =>
  lev
    ? "md:grid-cols-[2fr_1fr_1fr_1fr_1.1fr_1.2fr_auto]"
    : "md:grid-cols-[2fr_1fr_1fr_1fr_0.7fr_1.2fr_auto]";

/** Underlying APY as a single value or a low–high range (supplyApyLow–supplyApy). */
function underlyingApyText(market: FirmMarket): string {
  const apy = marketSupplyApy(market);
  const apyLow = market.supplyApyLow > 0 ? market.supplyApyLow + (market.extraApy || 0) : 0;
  if (apy <= 0) return "—";
  return apyLow > 0 && apyLow < apy ? `${formatPercent(apyLow)} - ${formatPercent(apy)}` : formatPercent(apy);
}

function MarketRow({
  market,
  tvl,
  walletBalance,
  isLeverageView,
  dbrPriceUsd,
}: {
  market: FirmMarket;
  tvl: number;
  walletBalance: number;
  isLeverageView: boolean;
  dbrPriceUsd: number;
}) {
  const apy = marketSupplyApy(market);
  const apyText = underlyingApyText(market);
  const hasPoints = !!(market.points && market.points > 0);
  const maxLev = theoreticalMaxLeverage(market.collateralFactor);
  const netApy = marketNetApy(market, dbrPriceUsd);
  const hasLiquidity = market.leftToBorrow >= 1;
  return (
    <Link
      href={`/markets/${market.name}`}
      className={cn(
        "group relative grid grid-cols-2 items-center gap-2 rounded-xl border border-border/60 bg-card px-4 py-3.5 transition-all hover:-translate-y-px hover:border-primary/40 hover:shadow-[0_0_24px_-14px_var(--color-primary)]",
        marketGrid(isLeverageView),
      )}
    >
      <RowTopPills market={market} walletBalance={walletBalance} dbrPriceUsd={dbrPriceUsd} />
      <div className="flex items-center gap-3">
        <AssetIcon market={market} size={36} />
        <div className="min-w-0">
          <div className="flex items-center gap-2 relative">
            <span className="truncate font-medium">{market.name}</span>
            <MarketInfoTip market={market} />
            {market.isPhasingOut && (
              <Badge variant="muted" className="hidden sm:inline-flex">
                Phasing out
              </Badge>
            )}
            {market.borrowPaused && !market.isPhasingOut && (
              <Badge variant="warning" className="hidden sm:inline-flex absolute top-[-20px] left-[-30px]">
                Paused
              </Badge>
            )}
          </div>
          <div className="truncate text-xs text-muted-foreground">{market.badgeInfo}</div>
          <div className="md:hidden">
            <PointsBadge market={market} leverage={isLeverageView ? maxLev : undefined} />
          </div>
        </div>
      </div>

      {/* mobile-only summary cell (right column) */}
      <div className="text-right md:hidden">
        <HeaderCell>{isLeverageView ? "Net-Yield" : "Underlying APY"}</HeaderCell>
        <span
          className={cn(
            "tabular-nums font-medium",
            (isLeverageView ? netApy > 0 : apy > 0) ? "text-success" : "text-foreground",
          )}
        >
          {isLeverageView
            ? netApy > 0
              ? formatPercent(netApy)
              : `Long up to x${maxLev.toFixed(1)}`
          : apyText}
        </span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{tvl > 0 ? shortenNumber(tvl, 2, true) : "—"}</span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.totalDebt, 2)}</span>
      </div>

      <div className="hidden text-left md:block">
        <span className="tabular-nums">{market.borrowPaused ? '—' : market.dolaLiquidity < 1 ? "—" : shortenNumber(market.dolaLiquidity, 2)}</span>
      </div>

      {/* <div className="hidden text-left md:block">
        <span className="tabular-nums">{shortenNumber(market.leftToBorrow, 2)}</span>
      </div> */}

      {/* C.F — dropped in the leverage views */}
      {!isLeverageView && (
        <div className="hidden text-left md:block">
          <span className="tabular-nums font-medium">{formatPercent(market.collateralFactor * 100, 0)}</span>
        </div>
      )}

      {/* Underlying APY (both views) — value + points / reward-type second line */}
      <div className="hidden flex-col items-start gap-0.5 text-left md:flex">
        {apy > 0 ? (
          <span className="inline-flex items-center whitespace-nowrap rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-success">
            {apyText}
          </span>
        ) : (
          <span className="tabular-nums text-muted-foreground">{apyText}</span>
        )}
        {/* Underlying APY shows the base (un-leveraged) points, or the reward-type label */}
        {hasPoints ? (
          <PointsBadge market={market} />
        ) : market.rewardTypeLabel ? (
          <span className="truncate text-xs text-muted-foreground">{market.rewardTypeLabel}</span>
        ) : null}
      </div>

      {/* Net-Yield / Max Long — leverage views only, right of Underlying APY */}
      {isLeverageView && (
        <div className="hidden flex-col items-start gap-0.5 text-left md:flex">
          {
            netApy > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2.5 py-1 text-xs font-semibold tabular-nums text-success">
                {formatPercent(netApy)}
                <span className="font-normal text-success/70">@ {maxLev.toFixed(1)}x</span>
              </span>
            ) : (
              <span className="inline-flex items-center rounded-full border border-border px-2.5 py-1 text-xs font-medium tabular-nums text-foreground">
                Long up to x{maxLev.toFixed(1)}
              </span>
            )
          }
          {/* the figure above is already net of the borrow rebate — without this
              it reads as pure collateral yield and looks unaccountably high */}
          {netApy > 0 && activeMerklBorrowApr(market) > 0 && (
            <span className="truncate text-xs text-muted-foreground">Incl. borrow reward</span>
          )}
          {/* leveraged points belong with the net yield */}
          <PointsBadge market={market} leverage={maxLev} />
        </div>
      )}

      <ChevronRight className="hidden size-4 text-muted-foreground transition-all group-hover:translate-x-0.5 group-hover:text-primary md:block" />
    </Link>
  );
}

/** Connected user's positions, shown above the markets list. */
function MyPositions({ dbrPriceUsd }: { dbrPriceUsd: number }) {
  const { address } = useAccount();
  const { positions: allPositions, isConnected, isLoading } = usePortfolio();
  const accountDbr = useAccountDbr();
  const walletBalances = useCollateralBalances(allPositions.map((p) => p.market));
  const { dbrRefPrice, saveDbrRefPrice } = useDbrRefPrice(address);
  const [yieldDialogOpen, setYieldDialogOpen] = useState(false);
  const [refPriceDialogOpen, setRefPriceDialogOpen] = useState(false);
  const [posSort, setPosSort] = useState<{ key: PositionSortKey; dir: "asc" | "desc" } | null>(null);

  const onPosSort = (k: PositionSortKey) =>
    setPosSort((prev) => (prev?.key === k ? { key: k, dir: prev.dir === "asc" ? "desc" : "asc" } : { key: k, dir: "desc" }));

  // hide dust positions: anything under $1 of deposit value
  const positionsUnsorted = allPositions.filter((p) => p.depositsUsd >= 1);

  // computed before the sort because the net-equity-APY column sorts on it
  const yieldRows = useMemo(
    () => buildYieldRows(positionsUnsorted, dbrRefPrice),
    [positionsUnsorted, dbrRefPrice],
  );
  const yieldByMarket = useMemo(
    () => new Map(yieldRows.map((r) => [r.market.address.toLowerCase(), r])),
    [yieldRows],
  );

  const positions = useMemo(() => {
    if (!posSort) return positionsUnsorted;
    const dir = posSort.dir === "asc" ? 1 : -1;
    const val = (p: PortfolioPosition): number | string => {
      switch (posSort.key) {
        case "market": return p.market.name.toLowerCase();
        case "deposits": return p.depositsUsd;
        case "debt": return p.debt;
        case "borrowLimit": return p.debt > 0 ? 100 - p.perc : -1;
        // underwater has no finite ratio, but it is the most levered a position
        // gets — sorting it as such keeps the riskiest rows at the top
        case "leverage": return estimatedLeverage(p.depositsUsd, p.debt) ?? Infinity;
        // no ref price means no net APY for anyone, so they all tie and keep order
        case "netEquityApy":
          return yieldByMarket.get(p.market.address.toLowerCase())?.equityNetApy ?? -Infinity;
      }
    };
    return [...positionsUnsorted].sort((a, b) => {
      const av = val(a);
      const bv = val(b);
      if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
  }, [positionsUnsorted, posSort, yieldByMarket]);

  if (!isConnected) return null;
  if (isLoading) return <Skeleton className="h-24 w-full rounded-xl" />;
  if (positions.length === 0 && accountDbr.debt <= 0) return null;

  const showDbr = accountDbr.debt > 0;
  // out of DBR: has debt but the balance (and therefore runway) is depleted
  const outOfDbr = showDbr && accountDbr.balance <= 0;
  const runwayDanger = outOfDbr || (isFinite(accountDbr.daysLeft) && accountDbr.daysLeft < 30);

  // yield calculations
  const totalMonthlyYield = yieldRows.reduce((s, r) => s + r.monthlyUsdYield, 0);
  const totalMonthlyNetYield = yieldRows.reduce((s, r) => s + r.monthlyNetUsdYield, 0);
  const hasYield = totalMonthlyYield > 0;

  const totalDepositsUsd = positions.reduce((s, p) => s + p.depositsUsd, 0);

  return (
    <div className="space-y-3">
      <YieldBreakdownDialog
        open={yieldDialogOpen}
        onOpenChange={setYieldDialogOpen}
        positions={positions}
        dbrRefPrice={dbrRefPrice}
        liveDbrPrice={dbrPriceUsd}
        onSaveDbrRefPrice={saveDbrRefPrice}
      />

      <DbrRefPriceDialog
        open={refPriceDialogOpen}
        onOpenChange={setRefPriceDialogOpen}
        currentRefPrice={dbrRefPrice}
        liveDbrPrice={dbrPriceUsd}
        onSave={saveDbrRefPrice}
      />

      {showDbr && (
        <Card
          className={cn(
            "space-y-3 p-4",
            runwayDanger
              ? "border-destructive/50"
              : "border-primary/25 shadow-[0_0_24px_-16px_var(--color-primary)]",
          )}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-medium">
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-lg",
                  runwayDanger ? "bg-destructive/15 text-destructive" : "bg-primary/10 text-primary",
                )}
              >
                <Flame className="size-4" />
              </span>
              My DBR Runway
            </div>
            <div className="grid grid-cols-2 gap-x-8 gap-y-1 text-sm sm:grid-cols-4">
              <div>
                <div className="text-xs text-muted-foreground">Balance</div>
                <div className="tabular-nums font-medium">{shortenNumber(accountDbr.balance, 2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Monthly burn</div>
                <div className="tabular-nums font-medium">{shortenNumber(accountDbr.monthlyBurn, 2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Runway</div>
                <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
                  {isFinite(accountDbr.daysLeft) ? `${Math.floor(accountDbr.daysLeft)} days` : "∞"}
                </div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">Depletion</div>
                <div className={cn("tabular-nums font-medium", runwayDanger && "text-destructive")}>
                  {accountDbr.expiryTimestamp
                    ? new Date(accountDbr.expiryTimestamp).toLocaleDateString()
                    : "—"}
                </div>
              </div>
            </div>
          </div>
          {/* runway gauge: full bar = 1 year of DBR */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", runwayDanger ? "bg-destructive" : "bg-primary")}
              style={{
                width: `${Math.min(100, Math.max(2, (accountDbr.daysLeft / 365) * 100)).toFixed(1)}%`,
              }}
            />
          </div>

          {outOfDbr && (
            <div className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                You are out of DBR, please top-up your balance otherwise the daily cost is 0.15% of your debt.
              </span>
            </div>
          )}
        </Card>
      )}

      {/* bg-background: the rows are primary tints, so on skins with a patterned
          body (grids, gradients) it would otherwise show through them */}
      {positions.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-primary/25 bg-background">
          {/* ── header row: title + yield stats ── */}
          <div className="bg-primary/[0.04] px-4 py-3">
            <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
              <h2 className="text-[18px] font-semibold tracking-wide text-foreground">
                My Isolated Positions
                <span className="ml-1.5 text-muted-foreground">{shortenNumber(totalDepositsUsd, 2, true)}</span>
              </h2>

              {hasYield && (
                <div className="flex flex-wrap items-center gap-3">
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          onClick={() => setYieldDialogOpen(true)}
                          className="group flex cursor-pointer items-center gap-1.5 rounded-full border border-success/25 bg-success/[0.06] px-3 py-1 text-sm text-success transition-colors hover:border-success/40 hover:bg-success/10"
                        >
                          <span className="font-medium">Yield:</span>
                          <span className="font-bold tabular-nums">{formatDollar(totalMonthlyYield, 2)}/mo</span>
                          <Info className="size-3.5 text-success/40 transition-colors group-hover:text-success/70" />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" className="max-w-xs">
                        <p className="text-sm"><span className="font-bold">Estimated</span> monthly earnings from your deposits <span className="font-bold">at current yield and prices</span>. Does not account for borrowing cost.</p>
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>

                  {dbrRefPrice ? (
                    <TooltipProvider delayDuration={200}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            onClick={() => setYieldDialogOpen(true)}
                            className={cn(
                              "group flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition-colors",
                              totalMonthlyNetYield >= 0
                                ? "border-success/25 bg-success/[0.06] text-success hover:border-success/40 hover:bg-success/10"
                                : "border-destructive/25 bg-destructive/[0.06] text-destructive hover:border-destructive/40 hover:bg-destructive/10",
                            )}
                          >
                            <span className="font-medium">Net:</span>
                            <span className="font-bold tabular-nums">{formatDollar(totalMonthlyNetYield, 2)}/mo</span>
                            <Info className={cn("size-3.5 transition-colors", totalMonthlyNetYield >= 0 ? "text-success/40 group-hover:text-success/70" : "text-destructive/40 group-hover:text-destructive/70")} />
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="bottom" className="max-w-xs">
                          <p className="text-sm"><span className="font-bold">Estimated</span> monthly earnings from your deposits <span className="font-bold">at current yield and prices</span> minus the monthly DBR burn at the <span className="font-bold">DBR reference price</span> you set.</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setRefPriceDialogOpen(true)}
                      className="cursor-pointer text-base text-muted-foreground underline decoration-muted-foreground/30 underline-offset-2 transition-colors hover:text-foreground hover:decoration-foreground/50"
                    >
                      Set DBR ref for net-yield
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── column labels ── */}
          <TooltipProvider delayDuration={200}>
            {/* pb leaves room for the first row's top-edge pills, which hang 8px
                above it — with pb-0 they sat on top of the column labels */}
            <div className="hidden grid-cols-[2fr_1fr_1fr_1fr_1fr_1.2fr_auto] gap-2 border-t border-primary/15 bg-primary/[0.02] px-4 pt-4 pb-3 md:grid">
              <PositionHeader
                label="Market"
                hint="The isolated market this collateral is deposited in. Each position stands alone, its debt and liquidation are independent of your others."
                sortKey="market"
                sort={posSort}
                onSort={onPosSort}
                className="pl-[48px]"
              />
              <PositionHeader
                label="Deposits"
                hint="Collateral you have deposited in this market: the token amount, and its value at the market's oracle price."
                sortKey="deposits"
                sort={posSort}
                onSort={onPosSort}
              />
              <PositionHeader
                label="Debt"
                hint="DOLA borrowed against this collateral. It doesn't grow on its own, DBR is what you spend to carry it."
                sortKey="debt"
                sort={posSort}
                onSort={onPosSort}
              />
              <PositionHeader
                label="Borrow limit"
                hint="How much of this market's borrowing capacity you're using, given its collateral factor. The closer to 100%, the closer to liquidation."
                sortKey="borrowLimit"
                sort={posSort}
                onSort={onPosSort}
              />
              <PositionHeader
                label="Est. leverage"
                hint="Deposits ÷ equity, where equity is deposits minus debt. 1x is unlevered; 4x means three quarters of the position is borrowed. An estimate: it uses current oracle prices and counts DOLA at $1."
                sortKey="leverage"
                sort={posSort}
                onSort={onPosSort}
              />
              <PositionHeader
                label="Net equity APY"
                hint="The collateral's yield minus your DBR borrowing cost, plus any Merkl borrow rewards, annualised over your equity rather than your deposits, so leverage is reflected in it. Needs a DBR reference price to compute."
                sortKey="netEquityApy"
                sort={posSort}
                onSort={onPosSort}
              />
              {/* stands in for the row's chevron — must match its width or the fr
                  columns resolve differently here than in the rows */}
              <div className="w-4" />
            </div>
          </TooltipProvider>

          {/* ── position rows ── */}
          {positions.map((p, idx) => {
            const risk = getRiskLevel(p.perc);
            const isLast = idx === positions.length - 1;
            return (
              <Link
                key={p.market.address}
                href={`/markets/${p.market.name}`}
                className={cn(
                  "relative grid grid-cols-2 items-center gap-2 bg-primary/[0.02] px-4 py-3.5 transition-colors hover:bg-primary/[0.06] md:grid-cols-[2fr_1fr_1fr_1fr_1fr_1.2fr_auto]",
                  !isLast && "border-b border-primary/15",
                )}
              >
                <RowTopPills
                  market={p.market}
                  walletBalance={walletBalances[p.market.address.toLowerCase()] ?? 0}
                  dbrPriceUsd={dbrPriceUsd}
                />
                <div className="flex items-center gap-3">
                  <AssetIcon market={p.market} size={36} />
                  <div className="min-w-0">
                    <span className="truncate font-medium">{p.market.name}</span>
                    <div className="truncate text-xs text-muted-foreground">
                      {p.market.isPhasingOut ? "Phasing out: consider exiting" : p.market.badgeInfo}
                    </div>
                  </div>
                </div>
                <div className="text-right md:text-left">
                  <HeaderCell className="md:hidden">Deposits</HeaderCell>
                  <div className="tabular-nums font-medium">{shortenNumber(p.deposits, 2)}</div>
                  <div className="text-xs text-muted-foreground">{formatDollar(p.depositsUsd, 0)}</div>
                </div>
                <div className="hidden md:block">
                  <span className={`tabular-nums ${p.debt > 0 ? '' : 'text-muted-foreground'}`}>
                    {p.debt > 0 ? shortenNumber(p.debt, 2) : '—'}
                  </span>
                </div>
                <div className="hidden md:block">
                  <span className="tabular-nums" style={{ color: RISK_COLORS[risk] }}>
                    {p.debt > 0 ? formatPercent(100 - p.perc, 2) : "—"}
                  </span>
                </div>
                <div className="hidden md:block">
                  {(() => {
                    const lev = estimatedLeverage(p.depositsUsd, p.debt);
                    return (
                      <span
                        className={cn(
                          "tabular-nums",
                          // unlevered is the uninteresting case — keep it quiet
                          lev != null && lev > 1.005 ? "font-medium" : "text-muted-foreground",
                        )}
                      >
                        {formatLeverage(lev)}
                      </span>
                    );
                  })()}
                </div>
                <div className="hidden flex-col items-start gap-0.5 text-left md:flex">
                  {(() => {
                    const row = yieldByMarket.get(p.market.address.toLowerCase());
                    const netApy = row?.equityNetApy ?? null;
                    return (
                      <>
                        {!dbrRefPrice ? (
                          <span className="whitespace-nowrap text-xs italic text-muted-foreground">
                            ref price not set
                          </span>
                        ) : netApy == null ? (
                          <span className="tabular-nums text-muted-foreground">—</span>
                        ) : (
                          <span
                            className={cn(
                              "inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
                              netApy >= 0
                                ? "bg-success/10 text-success"
                                : "bg-destructive/10 text-destructive",
                            )}
                          >
                            {formatPercent(netApy)}
                          </span>
                        )}
                        {/* the figure above is already net of the borrow rebate — only
                            worth saying once there's a figure to qualify */}
                        {netApy != null && activeMerklBorrowApr(p.market) > 0 && (
                          <span className="truncate text-xs text-muted-foreground">
                            Incl. borrow reward
                          </span>
                        )}
                        {/* points scale with the position, so show them at its leverage */}
                        <PointsBadge market={p.market} leverage={row?.leverage ?? 1} leverageDecimals={2} />
                      </>
                    );
                  })()}
                </div>
                <ChevronRight className="hidden size-4 text-muted-foreground md:block" />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function MarketsExplorer() {
  const { markets, isLoading } = useMarkets();
  const dbr = useDbrPrice();
  const { tvls } = useFirmTvl();
  const { isConnected } = useAccount();
  const { positions } = usePortfolio();
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<CategoryKey>("stableLev");
  const [sort, setSort] = useState<{ key: MarketSortKey; dir: "asc" | "desc" } | null>(null);

  const dbrPriceUsd = dbr?.priceUsd ?? 0;
  const isLeverageView = category === "stableLev" || category === "volatileLev";

  const tvlByAddress = useMemo(() => {
    const map = new Map<string, number>();
    tvls.forEach((t) => map.set(t.market.address.toLowerCase(), t.tvl));
    return map;
  }, [tvls]);
  const tvlOf = (m: FirmMarket) => tvlByAddress.get(m.address.toLowerCase()) ?? 0;

  const collateralBalances = useCollateralBalances(markets);

  const onSort = (k: MarketSortKey) =>
    setSort((prev) => (prev?.key === k ? { key: k, dir: prev.dir === "asc" ? "desc" : "asc" } : { key: k, dir: "desc" }));

  const netApyOf = (m: FirmMarket) => marketNetApy(m, dbrPriceUsd);

  const filtered = useMemo(() => {
    const matcher = CATEGORIES.find((c) => c.key === category)!.match;
    // phased-out markets are hidden unless the user has a position in them (> $1)
    const heldPhasedOut = new Set(
      positions.filter((p) => p.depositsUsd > 1).map((p) => p.market.address),
    );
    const list = markets
      .filter((m) => !m.isPhasingOut || heldPhasedOut.has(m.address))
      .filter((m) => m.name.toLowerCase().includes(search.toLowerCase().trim()))
      .filter(matcher);

    if (sort) {
      const dir = sort.dir === "asc" ? 1 : -1;
      const val = (m: FirmMarket): number | string => {
        switch (sort.key) {
          case "market": return m.name.toLowerCase();
          case "cf": return m.collateralFactor;
          case "tvl": return tvlOf(m);
          case "debt": return m.totalDebt;
          case "available": return m.leftToBorrow;
          case "dolaLiquidity": return m.dolaLiquidity;
          case "underlyingApy": return marketSupplyApy(m);
          case "yield": return isLeverageView ? netApyOf(m) : marketSupplyApy(m);
        }
      };
      return [...list].sort((a, b) => {
        const av = val(a);
        const bv = val(b);
        if (typeof av === "number" && typeof bv === "number") return (av - bv) * dir;
        return String(av).localeCompare(String(bv)) * dir;
      });
    }
    // default sort
    return list.sort((a, b) => (isLeverageView ? netApyOf(b) - netApyOf(a) : b.totalDebt - a.totalDebt));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets, search, category, positions, isLeverageView, dbrPriceUsd, sort, tvlByAddress]);

  return (
    <div className="space-y-6">
      {isConnected && <MyPositions dbrPriceUsd={dbrPriceUsd} />}

      <div className="space-y-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wide text-foreground">
            Markets
            {/* {!isLoading && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold tabular-nums text-primary">
                {filtered.length}
              </span>
            )} */}
          </h2>
          <div className="relative max-w-xs">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search markets…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="rounded-full pl-9"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              onClick={() => setCategory(c.key)}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
                category === c.key
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
              )}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* border-x matches the row cards' 1px side borders — without it the header's
            content box is 2px wider and every column drifts */}
        <div className={cn("hidden gap-2 border-x border-x-transparent px-4 md:grid", marketGrid(isLeverageView))}>
          <SortHeader label="Market" sortKey="market" sort={sort} onSort={onSort} className="pl-[48px]" />
          <SortHeader label="TVL" sortKey="tvl" sort={sort} onSort={onSort} />
          <SortHeader label="DOLA Borrowed" sortKey="debt" sort={sort} onSort={onSort} />
          <SortHeader label="DOLA Liquidity" sortKey="dolaLiquidity" sort={sort} onSort={onSort} />
          {/* <SortHeader label="Available" sortKey="available" sort={sort} onSort={onSort} /> */}
          {!isLeverageView && <SortHeader label="C.F" sortKey="cf" sort={sort} onSort={onSort} />}
          <SortHeader label="Underlying APY" sortKey="underlyingApy" sort={sort} onSort={onSort} />
          {isLeverageView && (
            <SortHeader label="Net-Yield / Max Long" sortKey="yield" sort={sort} onSort={onSort} />
          )}
          {/* same as above: matches the row chevron so the columns line up */}
          <div className="w-4" />
        </div>

        <div className="space-y-2">
          {isLoading
            ? Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)
            : filtered.map((m) => (
              <MarketRow
                key={market_key(m)}
                market={m}
                tvl={tvlOf(m)}
                walletBalance={collateralBalances[m.address.toLowerCase()] ?? 0}
                isLeverageView={isLeverageView}
                dbrPriceUsd={dbrPriceUsd}
              />
            ))}
          {!isLoading && filtered.length === 0 && (
            <div className="rounded-xl border border-dashed border-border py-12 text-center text-sm text-muted-foreground">
              No markets match your filters.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function market_key(m: FirmMarket) {
  return m.address || m.name;
}
