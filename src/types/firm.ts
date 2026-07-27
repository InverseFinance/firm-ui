import type { Address } from "viem";

export type BadgeProps = { bgColor?: string; color?: string };

export type FirmToken = {
  address: string;
  name: string;
  symbol: string;
  coingeckoId?: string;
  image?: string;
  protocolImage?: string;
  decimals: number;
  isWrappedChainCoin?: boolean;
  isStable?: boolean;
  isLP?: boolean;
  isYearnV2LP?: boolean;
  isCrvLP?: boolean;
  pairs?: string[];
  link?: string;
};

export type AleTransformerType =
  | "marketAddress"
  | "marketAddressAndAmount"
  | "marketAddressAndAmountAndPendleData"
  | "";

/**
 * Static, hand-maintained market metadata (ported from variables/firm-markets.ts).
 * Live numbers (price, debt, liquidity, CF, APYs, underlying) are merged in from
 * the Inverse Finance API at runtime — see lib/markets.ts.
 */
export type FirmMarketConfig = {
  name: string;
  collateral: string;
  address: string;
  escrowImplementation: string;
  icon?: string;
  helper?: boolean;
  oracleType: string;
  oracleStartingBlock?: number;
  startingBlock: number;
  badgeInfo?: string;
  badgeProps?: BadgeProps;
  isInv?: boolean;
  isGovTokenCollateral?: boolean;
  govLink?: string;
  rewardVault?: string;
  rewardAccountant?: string;
  hasClaimableRewards?: boolean;
  isStakedaoStrategy?: boolean
  hasStakingLikeRewards?: boolean;
  rewardTypeLabel?: string;
  claimMethod?: string;
  convexRewardsAddress?: string;
  zapperAppGroup?: string;
  // phasing-out
  isPhasingOut?: boolean;
  phasingOutComment?: string;
  phasingOutLink?: string;
  hasNowInvalidFeed?: boolean;
  // leverage / ALE
  aleTransformerType?: AleTransformerType;
  isAleWithoutSwap?: boolean;
  isLeverageComingSoon?: boolean;
  isLeverageSuspended?: boolean;
  nonProxySwapType?: string;
  // wrapped / yearn / erc4626
  rootLp?: string;
  underlyingSymbol?: string;
  underlyingWithPricePerShare?: boolean;
  isERC4626Collateral?: boolean;
  // pendle
  expiry?: string;
  noZap?: boolean;
  fixedFeed?: boolean;
  // misc
  points?: number;
  pointsImage?: string;
};

/** Live market data as returned by /api/f2/fixed-markets. */
export type FirmMarketLive = {
  market: string;
  oracle: string;
  oracleFeed: string;
  borrowController: string;
  collateralSymbol: string;
  collateralName: string;
  decimals: number;
  totalDebt: number;
  leftToBorrow: number;
  dailyLimit: number;
  dailyBorrows: number;
  dolaLiquidity: number;
  minDebt: number;
  collateralFactor: number; // 0..1
  liquidationFactor: number;
  liquidationFee: number;
  liquidationIncentive: number;
  replenishmentIncentive: number;
  ceiling: number;
  price: number;
  borrowPaused: boolean;
  extraRewardApy: number;
  underlying: FirmToken;
  supplyApy: number;
  extraApy: number;
  supplyApyLow: number;
  isPendle?: boolean;
  isPendleMatured?: boolean;
  isNewMarket?: boolean;
};

/** Static config merged with live data — the shape components consume. */
export type FirmMarket = FirmMarketConfig & FirmMarketLive;

/** Per-user position in a single market (derived from on-chain reads). */
export type FirmPosition = {
  escrow: Address | null;
  deposits: number; // collateral token units
  debt: number; // DOLA
  creditLimit: number;
  withdrawalLimit: number;
  collateralBalance: number; // wallet balance of collateral token
  // exact on-chain values — use these for "Max" so amounts round-trip without overshoot
  depositsRaw: bigint;
  debtRaw: bigint;
  collateralBalanceRaw: bigint;
};

/** Account-wide DBR state. */
export type AccountDBR = {
  balance: number; // current usable DBR (signed; can be negative => deficit)
  balanceRaw: bigint; // exact on-chain signed balance (for "Max")
  debt: number; // total DOLA debt across all markets (per DBR contract)
  dailyBurn: number;
  monthlyBurn: number;
  expiryTimestamp: number | null; // when DBR runs out at current burn
  daysLeft: number;
  depletionPerc: number; // 0..100, % of a year of runway
};
