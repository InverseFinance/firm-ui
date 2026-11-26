// FiRM's claim helper (StakingRewardsClaimAndStakeHelper): claims the rewards of the
// caller's own staking-rewards escrow (sSwanUSD's SWAN) and, in the same call, stakes
// them on their Monolith DAO or deposits them in their endorsed Yearn vault, the staked
// tokens or vault shares going to the caller. The escrow lets it claim once its owner
// allows it (allowClaimOnBehalf, a one-time call the transaction includes until then).
import { readContract } from "@wagmi/core";
import { parseAbi, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { contractCall, sendTxCalls, type TxCall } from "@/lib/tx-send";
import { getMonolithStaking, type MonolithStaking } from "@/lib/monolith";
import type { FirmMarket } from "@/types/firm";

export const CLAIM_HELPER = "0x286e09BDcaCA2417d12e146979e29Faac0140548" as Address;

const CLAIM_HELPER_ABI = parseAbi([
  "function claimAndStake(address market, uint256 daoId) returns (uint256)",
  "function claimAndStakeTo(address market, uint256 daoId, address recipient) returns (uint256)",
  "function claimAndCompound(address market, address vault, uint256 minShares) returns (uint256)",
  "function claimAndCompoundTo(address market, address vault, uint256 minShares, address recipient) returns (uint256)",
]);

/** Another address the staked tokens or vault shares go to, rather than the borrower: its name too, when it has one. */
export type ClaimRecipient = { address: Address; name?: string };

/**
 * Why an address can't have the claim's staked tokens or vault shares, if it can't: the
 * helper refuses itself (InvalidRecipient), a Yearn vault won't mint shares to itself
 * (its maxDeposit is 0 there), and a stake minted to the staker itself would be locked in
 * it for good. `target` is the staker or the vault the claim goes to.
 */
export function claimRecipientRefusal(address: Address, target?: Address): "helper" | "target" | null {
  const a = address.toLowerCase();
  if (a === CLAIM_HELPER.toLowerCase()) return "helper";
  if (target && a === target.toLowerCase()) return "target";
  return null;
}

function checkRecipient(recipient: ClaimRecipient | undefined, target: Address) {
  if (recipient && claimRecipientRefusal(recipient.address, target)) throw new Error("That address can't be the recipient");
}
const STAKING_ESCROW_ABI = parseAbi([
  "function allowlist(address allowee) view returns (bool)",
  "function allowClaimOnBehalf(address allowee)",
  "function claimable() view returns (uint256)",
]);
const VAULT_ABI = parseAbi(["function previewDeposit(uint256 assets) view returns (uint256)"]);

export type RewardVault = { vault: Address; symbol: string };

/**
 * Yearn vaults a reward token can go in, by lowercase token: endorsed in the registry the
 * helper checks (Yearn V3 Vault Registry, 0xd40e…B038), with the token as their asset.
 */
const REWARD_VAULTS: Record<string, RewardVault> = {
  // SWAN: Yearn's SWAN vault, whose strategy stakes it on Monolith and compounds the revenue
  "0xd0a32f6d4850f9d6df7d4f8f84af1fcd3cf993cc": { vault: "0xcE918671E6D9e56E19c5Cbc4DC45655d80C65265", symbol: "yvSWAN" },
};

// Yearn's indexer (Kong), which answers browsers (CORS *)
const KONG_GQL_URL = "https://kong.yearn.fi/api/gql";

type KongVault = {
  apy?: { net?: number | null } | null;
  performance?: { oracle?: { netAPR?: number | null } | null } | null;
};

const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/**
 * A Yearn vault's estimated APY, in %, as yearn.fi shows it: its APR oracle's net APR
 * (after the vault's fees), compounded weekly. Without an oracle figure, its net APY
 * over the past week; null when Yearn has neither.
 */
export async function fetchVaultApy(vault: Address): Promise<{ apy: number; estimated: boolean } | null> {
  const res = await fetch(KONG_GQL_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `{ vault(chainId: 1, address: "${vault}") { apy { net } performance { oracle { netAPR } } } }`,
    }),
  });
  if (!res.ok) throw new Error(`Yearn ${res.status}`);
  const json = (await res.json()) as { data?: { vault?: KongVault | null } };
  const netApr = json.data?.vault?.performance?.oracle?.netAPR;
  if (finite(netApr)) return { apy: ((1 + netApr / 52) ** 52 - 1) * 100, estimated: true };
  const net = json.data?.vault?.apy?.net;
  return finite(net) ? { apy: net * 100, estimated: false } : null;
}

/** Where the helper can take a market's rewards, if anywhere: the token's Monolith staking, its Yearn vault. */
export function claimHelperOptions(market: FirmMarket): { stake?: MonolithStaking; vault?: RewardVault } | undefined {
  // only a staking-rewards escrow (sSwanUSD's) lets the helper claim for its owner
  const token = market.stakingRewardsToken;
  if (!token) return undefined;
  const stake = getMonolithStaking(token);
  const vault = REWARD_VAULTS[token.toLowerCase()];
  return stake || vault ? { stake, vault } : undefined;
}

/** Whether the escrow already lets the helper claim, and the vault shares its rewards would mint now. */
export async function fetchClaimHelperState(
  escrow: Address,
  claimable: bigint,
  vault?: Address,
): Promise<{ allowed: boolean; shares?: bigint }> {
  const [allowed, shares] = await Promise.all([
    readContract(wagmiConfig, { address: escrow, abi: STAKING_ESCROW_ABI, functionName: "allowlist", args: [CLAIM_HELPER] }),
    vault && claimable > 0n
      ? readContract(wagmiConfig, { address: vault, abi: VAULT_ABI, functionName: "previewDeposit", args: [claimable] })
      : undefined,
  ]);
  return { allowed, shares };
}

/** The escrow's one-time allowance for the helper, unless it has it already. */
const allowHelper = (escrow: Address, allowed: boolean): TxCall[] =>
  allowed
    ? []
    : [contractCall({ address: escrow, abi: STAKING_ESCROW_ABI, functionName: "allowClaimOnBehalf", args: [CLAIM_HELPER] })];

async function claimable(escrow: Address): Promise<bigint> {
  const amount = await readContract(wagmiConfig, { address: escrow, abi: STAKING_ESCROW_ABI, functionName: "claimable" });
  if (amount === 0n) throw new Error("No rewards to claim yet");
  return amount;
}

/** Claim the escrow's rewards and stake them on their Monolith DAO, for the connected account or `recipient`. */
export async function txClaimAndStake(
  market: FirmMarket,
  escrow: Address,
  staking: MonolithStaking,
  recipient?: ClaimRecipient,
): Promise<Hash> {
  checkRecipient(recipient, staking.staker);
  const amount = await claimable(escrow);
  const { allowed } = await fetchClaimHelperState(escrow, amount);
  const marketAddress = market.address as Address;
  const daoId = BigInt(staking.daoId);
  return sendTxCalls([
    ...allowHelper(escrow, allowed),
    recipient
      ? contractCall({ address: CLAIM_HELPER, abi: CLAIM_HELPER_ABI, functionName: "claimAndStakeTo", args: [marketAddress, daoId, recipient.address] })
      : contractCall({ address: CLAIM_HELPER, abi: CLAIM_HELPER_ABI, functionName: "claimAndStake", args: [marketAddress, daoId] }),
  ]);
}

// How far under today's preview the vault's shares may come in: by the time the claim
// executes (a Safe's maybe days later) its rewards have grown, but so has the vault's
// share price, as its profits unlock
const VAULT_SHARES_SLIPPAGE_BPS = 100n;

/** Claim the escrow's rewards and deposit them in the Yearn vault, its shares going to the connected account or `recipient`. */
export async function txClaimAndCompound(
  market: FirmMarket,
  escrow: Address,
  vault: RewardVault,
  recipient?: ClaimRecipient,
): Promise<Hash> {
  checkRecipient(recipient, vault.vault);
  const amount = await claimable(escrow);
  const { allowed, shares } = await fetchClaimHelperState(escrow, amount, vault.vault);
  if (!shares) throw new Error(`The ${vault.symbol} vault can't take a deposit this small`);
  const minShares = (shares * (10_000n - VAULT_SHARES_SLIPPAGE_BPS)) / 10_000n;
  const marketAddress = market.address as Address;
  return sendTxCalls([
    ...allowHelper(escrow, allowed),
    recipient
      ? contractCall({
          address: CLAIM_HELPER,
          abi: CLAIM_HELPER_ABI,
          functionName: "claimAndCompoundTo",
          args: [marketAddress, vault.vault, minShares, recipient.address],
        })
      : contractCall({ address: CLAIM_HELPER, abi: CLAIM_HELPER_ABI, functionName: "claimAndCompound", args: [marketAddress, vault.vault, minShares] }),
  ]);
}

/** The escrow's one-time authorization of the helper, on its own: a first claim's step 1, where the wallet can't batch. */
export function txAllowClaimHelper(escrow: Address): Promise<Hash> {
  return sendTxCalls(allowHelper(escrow, false));
}

/**
 * A first claim through the helper, which needs the escrow's authorization first: shown
 * in two steps, with their progress, by the app-wide ClaimFlowModal. App-wide because
 * the dashboard drops a rewards card as soon as it's claimed, a modal inside it with it.
 */
export type ClaimFlow = {
  /** a new flow opens fresh */
  id: string;
  market: FirmMarket;
  escrow: Address;
  destination: "stake" | "vault";
  reward: { token: Address; symbol: string; decimals: number; raw: bigint };
  stake?: MonolithStaking;
  vault?: RewardVault;
  /** where the staked tokens or vault shares go, when not to the borrower */
  recipient?: ClaimRecipient;
};

type FlowState = { flow: ClaimFlow | null; open: boolean };

let flowState: FlowState = { flow: null, open: false };
const flowListeners = new Set<() => void>();

function setFlowState(next: FlowState) {
  flowState = next;
  flowListeners.forEach((listener) => listener());
}

export function startClaimFlow(flow: ClaimFlow) {
  setFlowState({ flow, open: true });
}

export function closeClaimFlow() {
  setFlowState({ ...flowState, open: false });
}

export function subscribeClaimFlow(listener: () => void) {
  flowListeners.add(listener);
  return () => {
    flowListeners.delete(listener);
  };
}

export function getClaimFlow(): FlowState {
  return flowState;
}

const NO_FLOW: FlowState = { flow: null, open: false };

export function getServerClaimFlow(): FlowState {
  return NO_FLOW;
}
