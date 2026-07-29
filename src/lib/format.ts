// Number / currency / date formatting helpers.

export function shortenNumber(
  value: number | null | undefined,
  precision = 2,
  isDollar = false,
  showPlusSign = false,
): string {
  if (value === null || value === undefined || isNaN(value)) return isDollar ? "$0" : "0";
  const dollar = isDollar ? "$" : "";
  const sign = value < 0 ? "-" : showPlusSign ? "+" : "";
  const abs = Math.abs(value);

  let out: string;
  if (abs < 1e-8 && abs > 0) out = abs.toExponential(precision);
  else if (abs >= 1e9) out = `${(abs / 1e9).toFixed(precision)}b`;
  else if (abs >= 1e6) out = `${(abs / 1e6).toFixed(precision)}m`;
  else if (abs >= 1e3) out = `${(abs / 1e3).toFixed(precision)}k`;
  else out = abs.toFixed(precision);

  return `${sign}${dollar}${out}`;
}

export const removeTrailingZeros = (num: string) => {
    return num.replace(/(\.\d*?[1-9])0+([a-zA-Z])?$/, '$1$2').replace(/\.0+([a-zA-Z])?$/, '$1')
}

export const smartShortNumber = (value: number, precision = 2, isDollar = false, showMinPrecision = false) => {
    const num = shortenNumber(value, precision, isDollar, showMinPrecision);
    return removeTrailingZeros(num);
}

export function formatNumber(value: number | null | undefined, maxFrac = 2): string {
  if (value === null || value === undefined || isNaN(value)) return "0";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFrac,
  });
}

export function formatDollar(value: number | null | undefined, precision = 2, short = false): string {
  if (value === null || value === undefined || isNaN(value)) return "$0";
  if (short) return shortenNumber(value, precision, true);
  return value.toLocaleString("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 0,
    maximumFractionDigits: precision,
  });
}

export function formatPercent(value: number | null | undefined, precision = 2): string {
  if (value === null || value === undefined || isNaN(value)) return "0%";
  return `${value.toFixed(precision)}%`;
}

/** value provided as a 0..1 fraction (e.g. APY 0.61 = 61%? no — API already returns percent). */
export function formatApy(apyPercent: number | null | undefined, precision = 2): string {
  if (!apyPercent || isNaN(apyPercent)) return "0%";
  return `${apyPercent.toFixed(precision)}%`;
}

export function shortAddress(address?: string | null, chars = 4): string {
  if (!address) return "";
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

export function formatDate(timestamp: number | null | undefined): string {
  if (!timestamp) return "-";
  return new Date(timestamp).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatRelativeDays(days: number | null | undefined): string {
  if (days === null || days === undefined || !isFinite(days)) return "-";
  if (days >= 365) return `${(days / 365).toFixed(1)} years`;
  if (days >= 30) return `${(days / 30).toFixed(1)} months`;
  return `${Math.max(0, Math.round(days))} days`;
}
