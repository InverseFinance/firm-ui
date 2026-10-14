// Merkl v4 client — the borrow-incentive rewards FiRM campaigns pay out.
//
// Every rate and date the UI shows comes from the Inverse API
// (`merklBorrowApr`, `merklCampaignEndTimestamp`), so numbers have one source of
// truth and render even when Merkl is unreachable. This file covers the two
// things only Merkl can answer:
//
//   Campaigns  which token a campaign pays, so the UI can show its logo. Pure
//              decoration — fetched only while a campaign is live, and its
//              absence costs a logo, never a number.
//   Rewards    per-account balances and the merkle proofs needed to claim them.
//              Fetched only for a connected account.
//
// Merkl sends no Access-Control-Allow-Origin, so browser calls go through the
// same-origin rewrite in next.config.ts rather than straight to api.merkl.xyz.

import { parseAbi, type Address, type Hash } from "viem";
import { getAccount, writeContract, waitForTransactionReceipt } from "@wagmi/core";
import { wagmiConfig } from "@/lib/wagmi";
import { REWARD_TOKENS } from "@/lib/rewards";
import type { FirmMarket } from "@/types/firm";

const MERKL_BASE = "/api/merkl/v4";

/** Merkl's protocol id for FiRM — what the rewards endpoint filters on. */
export const MERKL_PROTOCOL_ID = "firm";

export const MAINNET_CHAIN_ID = 1;

/**
 * Merkl's Distributor, the same address on every chain it supports. Holds the
 * merkle root and the per-(user, token) claimed totals.
 */
export const MERKL_DISTRIBUTOR = "0x3Ef3D8bA38EBe18DB133cEc108f4D14CE00Dd9Ae" as Address;

/**
 * `amounts` are *cumulative* lifetime entitlements, not deltas — the contract
 * subtracts what it has already paid out. Passing the claimable delta instead
 * silently under-claims and burns the proof for the larger amount.
 *
 * Only the recipient (or an operator they approved) may call it; a third party
 * claiming on their behalf reverts `NotWhitelisted()`.
 */
const MERKL_DISTRIBUTOR_ABI = parseAbi([
  "function claim(address[] users, address[] tokens, uint256[] amounts, bytes32[][] proofs)",
]);

async function merklGet<T>(path: string): Promise<T> {
  const res = await fetch(`${MERKL_BASE}${path}`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Merkl ${res.status} for ${path}`);
  return (await res.json()) as T;
}

// ---------- reward tokens ----------

/** What the UI needs to show a reward token: a logo and a name, plus the address
 *  when known, so a claimable reward can be matched back to its entry. */
export type MerklRewardTokenDisplay = { address?: string; symbol?: string; icon?: string };

/**
 * Logos by symbol for reward tokens that arrive without one. Only a fallback:
 * the icon in the markets API's `merklRewardTokens` wins whenever it's set.
 */
export const MERKL_REWARD_ICONS: Record<string, string> = {
  BOLD: "https://assets.coingecko.com/coins/images/56069/standard/BOLD_logo.png?1748265087",
};

export const merklFallbackIcon = (symbol?: string) =>
  symbol ? MERKL_REWARD_ICONS[symbol] : undefined;

/**
 * Parse a market's `merklRewardTokens` from the Inverse API, live campaign or not.
 *
 * Deliberately permissive. The field may carry bare addresses or objects, and
 * the logo key is spelled differently by different producers, so anything
 * recognisable is accepted and anything else is skipped rather than throwing.
 */
export function parseMerklRewardTokens(
  raw: FirmMarket["merklRewardTokens"],
): MerklRewardTokenDisplay[] {
  if (!Array.isArray(raw)) return [];

  const out: MerklRewardTokenDisplay[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      // an address resolves through the shared reward-token map; anything else
      // is taken as a symbol
      const value = entry.trim();
      const known = REWARD_TOKENS[value.toLowerCase()];
      if (known)
        out.push({
          address: value.toLowerCase(),
          symbol: known.symbol,
          icon: known.image || merklFallbackIcon(known.symbol),
        });
      else if (value && !/^0x[0-9a-f]{40}$/i.test(value))
        out.push({ symbol: value, icon: merklFallbackIcon(value) });
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const known = entry.address ? REWARD_TOKENS[entry.address.toLowerCase()] : undefined;
    const symbol = entry.symbol || known?.symbol;
    const icon =
      entry.image || entry.icon || entry.logo || entry.logoURI || known?.image || merklFallbackIcon(symbol);
    if (symbol || icon) out.push({ address: entry.address?.toLowerCase(), symbol, icon });
  }
  // an entry that carries neither a name nor a logo is worse than none: it would
  // count as "the API answered" and suppress the Merkl fallback
  return out.filter((t) => t.symbol || t.icon);
}

/**
 * Reward tokens of a market's live campaign, from the Inverse API's
 * `merklRewardTokens`. An empty result means "ask Merkl instead", which is what
 * `useMerklRewardTokens` does — so this quietly takes over the moment the API
 * carries the field.
 */
export function merklRewardTokensOf(
  market: Pick<FirmMarket, "hasMerklRewards" | "merklRewardTokens"> | undefined,
): MerklRewardTokenDisplay[] {
  if (!market?.hasMerklRewards) return [];
  return parseMerklRewardTokens(market.merklRewardTokens);
}

// ---------- campaigns ----------

type MerklToken = {
  address: Address;
  symbol: string;
  decimals: number;
  icon?: string;
  price?: number;
};

type MerklOpportunity = {
  chainId: number;
  /** campaign subject — the FiRM market address for FIRM_DEBT campaigns */
  identifier: string;
  status: string;
  action: string;
  rewardsRecord?: { breakdowns?: { token?: MerklToken }[] };
};

/** The reward token a live campaign pays, keyed by lowercased market address. */
export type MerklCampaign = {
  market: string;
  /** true for BORROW campaigns: the incentive is paid on debt, not deposits */
  isBorrowSide: boolean;
  rewardSymbol?: string;
  rewardIcon?: string;
};

/**
 * Reward-token metadata for every live FiRM campaign, in one request.
 *
 * Only LIVE campaigns are kept. Nothing here affects a displayed rate — the
 * caller already has the APR and end date from the Inverse API — so a failure
 * degrades to a pill without a logo.
 */
export async function fetchMerklCampaigns(): Promise<Record<string, MerklCampaign>> {
  const opportunities = await merklGet<MerklOpportunity[]>(
    `/opportunities?type=FIRM_DEBT`,
  );
  const byMarket: Record<string, MerklCampaign> = {};
  for (const o of opportunities || []) {
    if (o.status !== "LIVE" || !o.identifier) continue;
    const token = o.rewardsRecord?.breakdowns?.find((b) => b.token)?.token;
    byMarket[o.identifier.toLowerCase()] = {
      market: o.identifier.toLowerCase(),
      isBorrowSide: o.action === "BORROW",
      rewardSymbol: token?.symbol,
      rewardIcon: token?.icon || undefined,
    };
  }
  return byMarket;
}

// ---------- claimable rewards ----------

type MerklUserReward = {
  recipient: Address;
  /** cumulative lifetime entitlement, in token units */
  amount: string;
  /** of `amount`, how much has already been claimed on-chain */
  claimed: string;
  /** accrued but not yet in a published root — NOT claimable yet */
  pending: string;
  proofs: `0x${string}`[];
  token: MerklToken;
  breakdowns?: { reason?: string; campaignId?: string; opportunityId?: string }[];
};

type MerklUserRewardsResponse = { rewards?: MerklUserReward[] }[];

export type MerklReward = {
  token: Address;
  symbol: string;
  decimals: number;
  icon?: string;
  price: number;
  /** claimable right now, in token units (cumulative entitlement minus claimed) */
  claimable: number;
  claimableUsd: number;
  /** accrued but awaiting Merkl's next root — shown, never claimed */
  pending: number;
  pendingUsd: number;
  /** the cumulative figure the Distributor expects — see MERKL_DISTRIBUTOR_ABI */
  cumulativeRaw: bigint;
  proofs: `0x${string}`[];
  /** lowercased market addresses this reward was earned on, from the breakdowns */
  markets: string[];
  /** Merkl opportunity ids behind this reward — the authoritative link back to a
   *  campaign, used when the reason string doesn't carry a market address */
  opportunityIds: string[];
};

/**
 * Whether a reward was earned on a market's campaign: by the market address when
 * Merkl's `reason` names one, else by the opportunity id, which the market's
 * `merklUrl` page carries as a path segment.
 */
export function isMerklRewardForMarket(
  reward: Pick<MerklReward, "markets" | "opportunityIds">,
  market: Pick<FirmMarket, "address" | "merklUrl">,
): boolean {
  if (reward.markets.includes(market.address.toLowerCase())) return true;
  if (!market.merklUrl || reward.opportunityIds.length === 0) return false;
  const segments = market.merklUrl.split(/[/?#]/);
  return reward.opportunityIds.some((id) => segments.includes(id));
}

/** Pull the market address out of a reason like `FIRM_DEBT_0xabc…`. */
function marketsFromBreakdowns(reward: MerklUserReward): string[] {
  const found = new Set<string>();
  for (const b of reward.breakdowns || []) {
    const match = /0x[a-fA-F0-9]{40}/.exec(b.reason || "");
    if (match) found.add(match[0].toLowerCase());
  }
  return [...found];
}

function opportunityIdsFromBreakdowns(reward: MerklUserReward): string[] {
  const found = new Set<string>();
  for (const b of reward.breakdowns || []) if (b.opportunityId) found.add(b.opportunityId);
  return [...found];
}

function toUnits(raw: string, decimals: number): number {
  // Number() on the raw string is fine at reward magnitudes and keeps the
  // fractional part that bigint division would drop.
  return Number(raw || "0") / 10 ** decimals;
}

/**
 * An account's FiRM rewards on Merkl.
 *
 * An empty result does not mean the account earned nothing: Merkl only exposes
 * a reward once it lands in a computed root, which lags the borrow by hours.
 * Callers should say "still accruing" rather than "none" when the account holds
 * debt in a campaign market.
 *
 * `chainId` is required by this endpoint — without it Merkl answers 400.
 */
export async function fetchMerklRewards(account: Address): Promise<MerklReward[]> {
  const data = await merklGet<MerklUserRewardsResponse>(
    `/users/${account}/protocols/${MERKL_PROTOCOL_ID}/rewards?chainId=${MAINNET_CHAIN_ID}`,
  );
  const rewards: MerklReward[] = [];
  for (const chain of data || []) {
    for (const r of chain.rewards || []) {
      const decimals = r.token?.decimals ?? 18;
      const price = r.token?.price ?? 0;
      const claimable = toUnits(r.amount, decimals) - toUnits(r.claimed, decimals);
      const pending = toUnits(r.pending, decimals);
      if (claimable <= 0 && pending <= 0) continue;
      rewards.push({
        token: r.token.address,
        symbol: r.token.symbol || "?",
        decimals,
        icon: r.token.icon || undefined,
        price,
        claimable: Math.max(0, claimable),
        claimableUsd: Math.max(0, claimable) * price,
        pending,
        pendingUsd: pending * price,
        cumulativeRaw: BigInt(r.amount || "0"),
        proofs: r.proofs || [],
        markets: marketsFromBreakdowns(r),
        opportunityIds: opportunityIdsFromBreakdowns(r),
      });
    }
  }
  return rewards;
}

/**
 * Claim Merkl rewards in a single transaction — the Distributor takes parallel
 * arrays, so every token goes in one call.
 *
 * Rewards without a proof are skipped: those are `pending` entries Merkl hasn't
 * rooted yet, and including one reverts the whole batch.
 */
export async function txClaimMerklRewards(rewards: MerklReward[]): Promise<Hash> {
  const { address: account } = getAccount(wagmiConfig);
  if (!account) throw new Error("Wallet not connected");

  const claimable = rewards.filter((r) => r.claimable > 0 && r.proofs.length > 0);
  if (claimable.length === 0) throw new Error("Nothing to claim yet");

  const hash = await writeContract(wagmiConfig, {
    address: MERKL_DISTRIBUTOR,
    abi: MERKL_DISTRIBUTOR_ABI,
    functionName: "claim",
    args: [
      claimable.map(() => account),
      claimable.map((r) => r.token),
      claimable.map((r) => r.cumulativeRaw),
      claimable.map((r) => r.proofs),
    ],
  });
  await waitForTransactionReceipt(wagmiConfig, { hash });
  return hash;
}
