// TVL the /f2/tvl API hasn't caught up with yet.
//
// The API recomputes FiRM TVL on its own cadence and stamps the result with a
// `timestamp`. A deposit or withdrawal the user just made doesn't show up until
// the next recompute, so the headline number visibly rolls back right after a
// transaction. We bridge that window: every collateral change is recorded here
// against the timestamp of the block that mined it, and anything the API hasn't
// caught up with yet is added on top of the API value.
//
// Two deliberate choices:
//  - Deltas are stored in collateral *units*, not USD. Repricing at read time
//    keeps the overlay honest while the collateral price moves.
//  - The block's timestamp is used, never the client clock, because it gets
//    compared against the API's server clock. A skewed local clock would
//    otherwise either double-count forever or never apply the delta at all.
//
// The store is global rather than per-account: a deposit is a fact about the
// protocol's TVL, so it still counts after the user switches wallets.

const STORAGE_KEY = "firm-tvl-deltas";

/** Belt and braces: drop anything this old even if the API timestamp never advances. */
const MAX_AGE_MS = 60 * 60 * 1000;

export type TvlDelta = {
  /** Tx hash — also the dedupe key, so a replayed confirmation can't count twice. */
  hash: string;
  /** Milliseconds, taken from the block that mined the tx. */
  blockTs: number;
  /** Lowercased market address. */
  market: string;
  /** Signed collateral delta, in collateral token units. */
  units: number;
};

const EMPTY: TvlDelta[] = [];

// getSnapshot has to return a referentially stable value or useSyncExternalStore
// re-renders forever, so the parsed list is cached until something writes.
let cache: TvlDelta[] | null = null;
const listeners = new Set<() => void>();

function read(): TvlDelta[] {
  if (cache) return cache;
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    cache = Array.isArray(parsed) ? (parsed as TvlDelta[]) : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

function write(next: TvlDelta[]) {
  cache = next;
  if (typeof window !== "undefined") {
    try {
      if (next.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // quota or private mode — the overlay is best-effort, never fatal
    }
  }
  listeners.forEach((l) => l());
}

export function subscribeTvlDeltas(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTvlDeltas(): TvlDelta[] {
  return read();
}

export function getServerTvlDeltas(): TvlDelta[] {
  return EMPTY;
}

/** Record a collateral change the API can't know about yet. Zero deltas are ignored. */
export function recordTvlDelta(delta: TvlDelta) {
  if (!delta.units || !isFinite(delta.units)) return;
  const existing = read();
  if (existing.some((d) => d.hash === delta.hash)) return;
  write([...existing, { ...delta, market: delta.market.toLowerCase() }]);
}

/**
 * Deltas the API hasn't absorbed yet, given the `timestamp` it reported.
 *
 * Anything mined at or before that timestamp is assumed reflected and dropped.
 * Dropping a beat too early is the safe direction: TVL falls back to the plain
 * API number for one refresh cycle, rather than counting a deposit twice.
 *
 * Pure — safe to call while rendering.
 */
export function filterPendingTvlDeltas(deltas: TvlDelta[], apiTimestamp?: number): TvlDelta[] {
  if (!deltas.length) return EMPTY;
  const cutoff = Math.max(apiTimestamp ?? 0, Date.now() - MAX_AGE_MS);
  const pending = deltas.filter((d) => d.blockTs > cutoff);
  return pending.length ? pending : EMPTY;
}

/**
 * Drop everything the API has caught up with. This writes, so call it from an
 * effect rather than during render.
 */
export function prunePendingTvlDeltas(apiTimestamp?: number) {
  const all = read();
  if (!all.length) return;
  const pending = filterPendingTvlDeltas(all, apiTimestamp);
  if (pending.length !== all.length) write(pending);
}

export function clearTvlDeltas() {
  if (read().length) write(EMPTY);
}

// ---------------------------------------------------------------------------
// Measuring the delta from the chain rather than from the form inputs. Reading
// the escrow balance either side of the transaction is exact for every flow —
// plain deposits and withdrawals, but also leverage, zaps and one-click exits,
// where the collateral that actually moves is a swap output nobody knows up
// front.
// ---------------------------------------------------------------------------
import { getAccount, getBlock, getTransactionReceipt, readContract } from "@wagmi/core";
import { formatUnits, zeroAddress, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { F2_MARKET_ABI, F2_ESCROW_ABI } from "@/config/abis";
import type { FirmMarket } from "@/types/firm";

/**
 * The connected user's collateral in a market, in token units — the quantity the
 * API multiplies by price to get TVL. Returns 0 rather than throwing: a missing
 * reading only costs us the overlay, and must never break a transaction.
 */
export async function readCollateralUnits(market: FirmMarket): Promise<number> {
  try {
    const account = getAccount(wagmiConfig).address;
    if (!account) return 0;
    const escrow = (await readContract(wagmiConfig, {
      address: market.address as Address,
      abi: F2_MARKET_ABI,
      functionName: "escrows",
      args: [account],
    })) as Address;
    if (!escrow || escrow === zeroAddress) return 0;
    const balance = (await readContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "balance",
    })) as bigint;
    return Number(formatUnits(balance, market.decimals ?? 18));
  } catch {
    return 0;
  }
}

/**
 * Record what a just-confirmed transaction did to `market`'s collateral, given
 * the balance read before it was sent. Silent on failure — best-effort overlay.
 */
export async function recordCollateralChange(
  market: FirmMarket,
  hash: Hash,
  unitsBefore: number,
): Promise<void> {
  try {
    const unitsAfter = await readCollateralUnits(market);
    const units = unitsAfter - unitsBefore;
    if (!units) return;
    const receipt = await getTransactionReceipt(wagmiConfig, { hash });
    const block = await getBlock(wagmiConfig, { blockNumber: receipt.blockNumber });
    recordTvlDelta({
      hash,
      blockTs: Number(block.timestamp) * 1000,
      market: market.address,
      units,
    });
  } catch {
    // no overlay for this tx; the API value still shows, just a little later
  }
}
