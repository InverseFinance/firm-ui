// APR/APY math for the DBR-revenue vaults (sDOLA, jrDOLA), ported from
// inverse-web util/dola-staking.ts and util/junior.ts. The API serves the same
// numbers, but from a cached snapshot — recomputing here lets the UI fold in
// on-chain totalAssets and a live clock instead of waiting on the cache.

export const ONE_DAY_SECS = 86_400;
/** Revenue is booked in weekly epochs, so the APRs compound weekly. */
export const WEEKS_PER_YEAR = 365 / 7;
/** The projection blends realized + forecasted revenue over a two-week window. */
const CALC_PERIOD_SECS = 14 * ONE_DAY_SECS;

/** Midnight UTC of the most recent Thursday — the start of the current revenue epoch. */
export function getLastThursdayTimestamp(ts?: number): number {
  const date = ts ? new Date(ts) : new Date();
  const utcMidnight = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
  const dayOfWeek = utcMidnight.getUTCDay();
  const daysSinceThursday = dayOfWeek >= 4 ? dayOfWeek - 4 : 7 - (4 - dayOfWeek);
  utcMidnight.setUTCDate(utcMidnight.getUTCDate() - daysSinceThursday);
  return utcMidnight.getTime();
}

export function aprToApy(apr: number, compoundingsPerYear = WEEKS_PER_YEAR): number {
  return ((1 + apr / 100 / compoundingsPerYear) ** compoundingsPerYear - 1) * 100;
}

export type VaultRatesInput = {
  /** Vault assets, in the vault's own asset: DOLA for sDOLA, sDOLA for jrDOLA. */
  totalAssets: number;
  /** Revenue booked so far in the running epoch, same unit as `totalAssets`. */
  weeklyRevenue: number;
  /** Revenue of the completed epoch the realized APR is derived from. */
  pastWeekRevenue: number;
  /** DBR earned per year per unit of asset. */
  dbrRatePerDola: number;
  /** DBR price in USD. Without it there's no forecast, only the realized APR. */
  dbrPriceUsd: number;
  /** Overridable for tests; defaults to now. */
  now?: number;
};

export type VaultRates = {
  /** Realized: last completed epoch's revenue, annualized. */
  apr: number;
  apy: number;
  /** Realized-so-far this epoch blended with the DBR-budget forecast. */
  projectedApr: number;
  projectedApy: number;
};

const ZERO_RATES: VaultRates = { apr: 0, apy: 0, projectedApr: 0, projectedApy: 0 };

/** Realized + projected rates for a DBR-revenue vault, all as percents. */
export function calcVaultRates({
  totalAssets,
  weeklyRevenue,
  pastWeekRevenue,
  dbrRatePerDola,
  dbrPriceUsd,
  now = Date.now(),
}: VaultRatesInput): VaultRates {
  if (!(totalAssets > 0)) return ZERO_RATES;

  const secondsPastEpoch = (now - getLastThursdayTimestamp(now)) / 1000;
  const realizedTimeInDays = secondsPastEpoch / ONE_DAY_SECS;
  const nextTotalAssets = totalAssets + weeklyRevenue;
  // guarded: at the very start of an epoch there's no elapsed time to annualize over
  const realized =
    realizedTimeInDays > 0 ? ((weeklyRevenue / realizedTimeInDays) * 365) / totalAssets : 0;
  const forecasted = (nextTotalAssets * dbrPriceUsd * dbrRatePerDola) / totalAssets;

  const projectedApr = dbrPriceUsd
    ? ((secondsPastEpoch / CALC_PERIOD_SECS) * realized +
        ((CALC_PERIOD_SECS - secondsPastEpoch) / CALC_PERIOD_SECS) * forecasted) *
      100
    : 0;
  const apr = ((pastWeekRevenue * WEEKS_PER_YEAR) / totalAssets) * 100;

  return {
    apr,
    apy: aprToApy(apr),
    projectedApr,
    projectedApy: aprToApy(projectedApr) || 0,
  };
}
