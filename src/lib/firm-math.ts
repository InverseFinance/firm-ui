// Pure FiRM position math, ported from inverse-web util/f2.ts (f2CalcNewHealth, getRiskColor, findMaxBorrow).
import type { FirmMarket } from "@/types/firm";

export const ONE_DAY_MS = 86_400_000;
export const ONE_YEAR_MS = 365 * ONE_DAY_MS;

export type HealthResult = {
  newCreditLimit: number;
  newCreditLeft: number;
  newDebt: number;
  newDebtSigned: number;
  newPerc: number; // 0..100 — % of credit line still free
  newLiquidationPrice: number | null;
  newDeposits: number;
};

/**
 * Recompute a position's health given current deposits/debt and optional deltas.
 * `price` and `collateralFactor` (0..1) come from the market.
 */
export function calcNewHealth(
  market: Pick<FirmMarket, "collateralFactor" | "price">,
  deposits: number,
  debt: number,
  depositsDelta = 0,
  debtDelta = 0,
): HealthResult {
  const cf = market.collateralFactor;
  const price = market.price;
  const newDeposits = Math.max(deposits + depositsDelta, 0);
  const newCreditLimit = newDeposits * cf * price;
  const newDebtSigned = debt + debtDelta;
  const newDebt = Math.max(newDebtSigned, 0);
  const newPerc =
    newCreditLimit > 0
      ? ((newCreditLimit - newDebt) / newCreditLimit) * 100
      : newDebt > 0
        ? 0
        : 100;
  const newCreditLeft = newCreditLimit - newDebt;
  const newLiquidationPrice =
    newDebt && newDeposits ? newDebt / (cf * newDeposits) : null;
  return {
    newCreditLimit,
    newCreditLeft,
    newDebt,
    newDebtSigned,
    newPerc,
    newLiquidationPrice,
    newDeposits,
  };
}

/** Max additional DOLA borrowable keeping a small safety buffer (~1% of credit). */
export function calcMaxBorrow(
  market: Pick<FirmMarket, "collateralFactor" | "price" | "leftToBorrow">,
  deposits: number,
  debt: number,
  depositsDelta = 0,
): number {
  const { newCreditLimit, newDebt } = calcNewHealth(market, deposits, debt, depositsDelta, 0);
  const available = Math.max(newCreditLimit - newDebt, 0);
  // keep a 1% buffer, and never exceed the market's remaining liquidity
  const buffered = available * 0.99;
  return Math.max(0, Math.min(buffered, market.leftToBorrow ?? Infinity));
}

/** Health → semantic risk level. Mirrors getRiskColor() thresholds. */
export type RiskLevel = "safe" | "caution" | "warning" | "danger";

export function getRiskLevel(perc: number): RiskLevel {
  if (perc >= 75) return "safe";
  if (perc >= 50) return "caution";
  if (perc >= 25) return "warning";
  return "danger";
}

export const RISK_COLORS: Record<RiskLevel, string> = {
  safe: "var(--color-success)",
  caution: "var(--color-warning)",
  warning: "oklch(0.7 0.18 50)",
  danger: "var(--color-destructive)",
};

/** Approximate DBR cost (in DBR) to cover `debt` DOLA for `durationDays` days. 1 DBR = 1 DOLA borrowed for 1 year. */
export function dbrCostForDuration(debt: number, durationDays: number): number {
  if (!debt || !durationDays) return 0;
  return (debt / 365) * durationDays;
}

/** Days of DBR runway left given a balance and current debt (burn = debt DOLA/year). */
export function dbrDaysLeft(dbrBalance: number, debt: number): number {
  if (!debt || debt <= 0) return Infinity;
  const dailyBurn = debt / 365;
  if (dailyBurn <= 0) return Infinity;
  return dbrBalance / dailyBurn;
}

/** Theoretical max leverage for a collateral factor (legacy calculateMaxLeverage). */
export function theoreticalMaxLeverage(collateralFactor: number): number {
  return 1 / (1 - collateralFactor);
}

/**
 * How much position each dollar of equity is carrying: deposits ÷ equity, where
 * equity is deposits minus debt. 1 is unlevered, 4 means three quarters of the
 * position is borrowed.
 *
 * This is the absolute leverage ratio, not the ALE's "multiply by" — it doesn't
 * depend on where the position started, and `theoreticalMaxLeverage` is the
 * ceiling it can reach at a given collateral factor. An estimate because both
 * inputs are USD values at current oracle prices, with DOLA counted at $1.
 *
 * Null when equity is non-positive: the position is underwater and a ratio
 * against nothing (or against negative capital) wouldn't mean anything.
 */
export function estimatedLeverage(depositsUsd: number, debtUsd: number): number | null {
  const equityUsd = depositsUsd - debtUsd;
  return equityUsd > 0 ? depositsUsd / equityUsd : null;
}

/**
 * Net yield at a given leverage (legacy calculateNetApy): supply APY compounded
 * by the multiplier, minus the fixed borrow rate (DBR price in USD × 100) paid
 * on the borrowed share.
 *
 * `merklBorrowApr` is a Merkl incentive paid on the debt, so it is a rebate on
 * the borrow rate rather than extra collateral yield — it only applies to the
 * borrowed share (m − 1), which is why a more levered position captures more of
 * it. This matches the API's own `maxNetApy` exactly.
 */
export function calculateNetApy(
  supplyApy: number,
  collateralFactor: number,
  dbrPriceUsd: number,
  multiplier?: number,
  merklBorrowApr = 0,
): number {
  const m = multiplier ?? theoreticalMaxLeverage(collateralFactor);
  return supplyApy * m - (dbrPriceUsd * 100 - merklBorrowApr) * (m - 1);
}

/**
 * The Merkl borrow rebate a market is actually earning, in percent.
 *
 * Zero once the campaign's end timestamp has passed. The API can keep reporting
 * a rate for a while after a campaign stops, and baking a dead incentive into a
 * net yield would overstate it with nothing on screen to explain the number.
 */
export function activeMerklBorrowApr(
  market: Pick<
    FirmMarket,
    "hasMerklRewards" | "merklBorrowApr" | "merklCampaignEndTimestamp"
  >,
  now = Date.now(),
): number {
  if (!market.hasMerklRewards) return 0;
  const endsAt = market.merklCampaignEndTimestamp;
  if (endsAt && endsAt <= now) return 0;
  return market.merklBorrowApr || 0;
}

/**
 * Collateral-side yield a market advertises: its supply APY plus any extra APY.
 *
 * `merklApy` is excluded on purpose — see the field's note in types/firm.ts.
 */
export function marketSupplyApy(market: Pick<FirmMarket, "supplyApy" | "extraApy">): number {
  return (market.supplyApy || 0) + (market.extraApy || 0);
}

/**
 * `calculateNetApy` wired straight from a market, so callers can't forget the
 * Merkl rebate or spell the yield total differently. Defaults to the market's
 * theoretical max leverage.
 */
export function marketNetApy(
  market: Pick<
    FirmMarket,
    | "supplyApy"
    | "extraApy"
    | "collateralFactor"
    | "hasMerklRewards"
    | "merklBorrowApr"
    | "merklCampaignEndTimestamp"
  >,
  dbrPriceUsd: number,
  multiplier?: number,
): number {
  return calculateNetApy(
    marketSupplyApy(market),
    market.collateralFactor,
    dbrPriceUsd,
    multiplier,
    activeMerklBorrowApr(market),
  );
}

/**
 * The borrow rate a position actually pays once a Merkl borrow incentive is
 * netted off, in percent. Floored at zero: a rebate larger than the DBR rate
 * means borrowing is free, not that the protocol pays you to hold debt.
 */
export function effectiveBorrowApr(
  dbrPriceUsd: number,
  merklBorrowApr = 0,
): number {
  return Math.max(0, dbrPriceUsd * 100 - merklBorrowApr);
}
