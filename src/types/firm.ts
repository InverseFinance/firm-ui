import type { Address } from "viem";

export type BadgeProps = { bgColor?: string; color?: string };

/** A reward token as the markets API may report it: an address, a symbol, or an
 *  object. Producers spell the logo field differently, so all are accepted. */
export type MerklRewardTokenEntry =
  | string
  | {
      address?: string;
      symbol?: string;
      decimals?: number;
      image?: string;
      icon?: string;
      logo?: string;
      logoURI?: string;
    };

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
  /** StakeDAO merkle distributor paying the market's extra rewards to depositors'
   *  wallets: what `rewardVault` earned them, per StakeDAO's hub, claimed from the
   *  distributor rather than the escrow. */
  stakedaoMerkleDistributor?: string;
  hasStakingLikeRewards?: boolean;
  rewardTypeLabel?: string;
  claimMethod?: string;
  convexRewardsAddress?: string;
  /** Reward token of an escrow that stakes the collateral in a staking-rewards
   *  pool: claimable() on the escrow, claimed with claim(). Ex: SWAN for sSwanUSD. */
  stakingRewardsToken?: string;
  zapperAppGroup?: string;
  // listing: the governance proposal adding the market, linked while it's coming soon
  listingProposalLink?: string;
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
  /** Logo of `underlyingSymbol`, shown where it can be picked as a leverage deposit. */
  underlyingImage?: string;
  underlyingWithPricePerShare?: boolean;
  isERC4626Collateral?: boolean;
  // pendle
  expiry?: string;
  /** The PT's market on Pendle (lowercase address), linked as where to get the PT. */
  pendleMarket?: string;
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
  /** Merkl incentive APR on the collateral side, in percent. Zero when no
   *  campaign is live. Deliberately NOT summed into the displayed supply APY
   *  yet — unconfirmed whether the API already folds it into `supplyApy`, and
   *  double-counting would stay invisible until a supply campaign goes live. */
  merklApy: number;
  /** Merkl incentive APR on the borrow side, in percent. Earned on DOLA debt,
   *  so it offsets the fixed borrow rate rather than adding to collateral
   *  yield — see `calculateNetApy`. Floats with total debt and expires with the
   *  campaign, so it is not a quoted rate. */
  merklBorrowApr: number;
  /** True while a Merkl campaign is live on this market. */
  hasMerklRewards: boolean;
  /** Token(s) the live campaign pays out, for showing a logo beside the rate.
   *  The API sends `{ address, symbol, icon }`; read it through
   *  `merklRewardTokensOf`, which also tolerates bare addresses and other
   *  spellings of the logo field. The UI falls back to asking Merkl directly
   *  when this is absent, as it was before this field shipped. */
  merklRewardTokens?: MerklRewardTokenEntry[] | null;
  /** The campaign's page on Merkl, linked from the borrow-reward tooltips and
   *  the Merkl rewards card. Optional: the links only show once it's set. */
  merklUrl?: string | null;
  /** When the live Merkl campaign stops paying, in milliseconds since epoch.
   *  Null on markets without one. Note the unit: Merkl's own API reports this
   *  in seconds. */
  merklCampaignEndTimestamp: number | null;
  underlying: FirmToken;
  supplyApy: number;
  extraApy: number;
  supplyApyLow: number;
  isPendle?: boolean;
  isPendleMatured?: boolean;
  isNewMarket?: boolean;
};

/** Static config merged with live data — the shape components consume. */
export type FirmMarket = FirmMarketConfig &
  FirmMarketLive & {
    /** Listed by the API before the governance proposal adding it executed: the
     *  API can't read the market on-chain yet, so its live numbers are zeros.
     *  Deposits already work; borrowing waits for the proposal. Set in lib/markets.ts. */
    isComingSoon?: boolean;
  };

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
  isLoading: boolean; // the balance isn't read yet (it reads 0 until then)
};
