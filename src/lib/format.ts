// Number / currency / date formatting helpers.

import { namedAddresses } from "@/config/addresses";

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
  // never use scientific formatting
  if (abs < 0.01 && abs > 0) out = "<0.01";
  else {
    const units = [
      { size: 1e9, suffix: "b" },
      { size: 1e6, suffix: "m" },
      { size: 1e3, suffix: "k" },
      { size: 1, suffix: "" },
    ];
    let i = units.findIndex(({ size }) => abs >= size);
    if (i === -1) i = units.length - 1;
    // the unit goes by the rounded value: 999,999 at 2 places is 1.00m, not 1000.00k
    if (i > 0 && Number((abs / units[i].size).toFixed(precision)) >= 1000) i--;
    out = `${(abs / units[i].size).toFixed(precision)}${units[i].suffix}`;
  }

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

export const namedAddress = (address: string) => {
  const name = Object.entries(namedAddresses)
    .find(([key, value]) => key.toLowerCase() === (address||'').toLowerCase());

  if (!!name) {
    return name[1];
  }
  return '';
}

export function shortAddress(address?: string | null, chars = 4, checkForName = true): string {
  if (!address) return "";
  if(checkForName){
    const name = namedAddress(address);
    if(name) return name;
  }
  return `${address.slice(0, chars + 2)}…${address.slice(-chars)}`;
}

/** Leverage ratio → "2.35x". Null (non-positive equity) has no ratio to show. */
export function formatLeverage(value: number | null | undefined): string {
  if (value === null || value === undefined || !isFinite(value)) return "—";
  return `${value.toFixed(2)}x`;
}

export function formatDate(timestamp: number | null | undefined): string {
  if (!timestamp) return "-";
  return new Date(timestamp).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

/** Short date + time, e.g. "Aug 18, 3:04 PM". */
export function formatDateTime(timestamp: number | null | undefined): string {
  if (!timestamp) return "-";
  return new Date(timestamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatRelativeDays(days: number | null | undefined): string {
  if (days === null || days === undefined || !isFinite(days)) return "-";
  if (days >= 365) return `${(days / 365).toFixed(1)} years`;
  if (days >= 30) return `${(days / 30).toFixed(1)} months`;
  return `${Math.max(0, Math.round(days))} days`;
}
