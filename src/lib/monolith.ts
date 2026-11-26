// Monolith (app.monolith.market) is the stablecoin factory behind SwanUSD. A Monolith
// coin can have a DAO, and staking that DAO's governance token earns a share of the
// coin market's revenue, paid in the coin. FiRM pays one such token as a reward (SWAN,
// on the sSwanUSD market): the rewards card can stake it as it's claimed (FiRM's claim
// helper, lib/claim-helper), and after a claim to the wallet the app offers to stake it.
import { readContract } from "@wagmi/core";
import { parseAbi, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { apiGet } from "@/lib/api";
import { requireAccount } from "@/lib/firm-tx";
import { approval, contractCall, sendTxCalls } from "@/lib/tx-send";
import { ERC20_ABI } from "@/config/abis";

export type MonolithStaking = {
  /** The DAO's StakedGovToken (sGOV): mints 1:1 for the token, non-transferable, votes once delegated. */
  staker: Address;
  /** The staked token's symbol. */
  stakedSymbol: string;
  /** The DAO's id in Monolith's coin DAO factory, which FiRM's claim helper stakes through. */
  daoId: number;
  /** The Monolith coin whose market revenue the stakers share, paid in that coin. */
  coinSymbol: string;
  /** Monolith's staking page for the token. */
  url: string;
};

/** Where a Monolith user sees their positions, stakes included. */
export const MONOLITH_DASHBOARD_URL = "https://app.monolith.market/dashboard";

/**
 * Reward tokens that are a Monolith DAO's governance token, keyed by lowercase address.
 * The staker is hardcoded, not read from Monolith's API, so an API answer can never pick
 * the contract users approve their tokens to.
 */
const MONOLITH_STAKING: Record<string, MonolithStaking> = {
  // SWAN (SwanDAO), paid by the sSwanUSD market
  "0xd0a32f6d4850f9d6df7d4f8f84af1fcd3cf993cc": {
    staker: "0xcBC108384e874D9B0436adE3918685BaA709e48c",
    stakedSymbol: "sSWAN",
    // its factory (0x02A5…9f4A) lists it first, with this staker
    daoId: 0,
    coinSymbol: "SwanUSD",
    url: "https://app.monolith.market/1/coin/2/stake/governance",
  },
};

export function getMonolithStaking(token: string): MonolithStaking | undefined {
  return MONOLITH_STAKING[token.toLowerCase()];
}

// Monolith's API sends CORS headers, so the browser calls it directly.
const COIN_DAOS_URL = "https://app.monolith.market/api/coindaos?cacheFirst=true&chainId=1";

type CoinDaosResponse = {
  daos?: { govToken?: string; govStakingApr?: number | null; govStaked?: number }[];
};

export type MonolithStakingStats = {
  /** Monolith's estimate, in %: the stakers' share of the market's yearly revenue at
   *  current rates, over the USD value staked. Null when Monolith can't price it. */
  apr: number | null;
  /** Gov tokens staked in total. */
  totalStaked: number;
};

export async function fetchMonolithStakingStats(govToken: string): Promise<MonolithStakingStats> {
  const data = await apiGet<CoinDaosResponse>(COIN_DAOS_URL);
  const dao = data.daos?.find((d) => d.govToken?.toLowerCase() === govToken.toLowerCase());
  if (!dao) throw new Error("Monolith doesn't list this token's DAO");
  return { apr: dao.govStakingApr ?? null, totalStaked: dao.govStaked ?? 0 };
}

const STAKED_GOV_ABI = parseAbi(["function depositFor(address account, uint256 value) returns (bool)"]);

/**
 * Stake up to `amount` of a gov token on Monolith for the connected account, approving
 * the staker first if needed (in the same transaction when the wallet batches, a Safe's
 * included). Capped at the wallet balance, so a claim that has partly left the wallet
 * since still stakes what's there.
 */
export async function txStakeOnMonolith(govToken: Address, amount: bigint): Promise<Hash> {
  const staking = getMonolithStaking(govToken);
  if (!staking) throw new Error("This token can't be staked on Monolith");
  const account = requireAccount();
  const balance = (await readContract(wagmiConfig, {
    address: govToken,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: [account],
  })) as bigint;
  const value = amount < balance ? amount : balance;
  if (value === 0n) throw new Error("Nothing left in your wallet to stake");

  return sendTxCalls([
    // the staker pulls the tokens
    approval(govToken, staking.staker, value),
    // distributes the market's pending revenue to the current stakers first, so the new
    // stake earns from the next distribution on
    contractCall({ address: staking.staker, abi: STAKED_GOV_ABI, functionName: "depositFor", args: [account, value] }),
  ]);
}

/** A claimed Monolith gov token, offered for staking in the app-wide modal. */
export type MonolithStakeOffer = {
  /** The claim's tx hash: a new claim opens a fresh offer. */
  id: string;
  token: Address;
  symbol: string;
  decimals: number;
  image?: string;
  /** USD price, 0 when unknown. */
  price: number;
  /** Exactly what the claim paid. */
  amount: bigint;
  /** already staked with the claim (FiRM's claim helper): the modal only confirms it */
  staked?: boolean;
  /** staked for another address than the connected one: the modal says whose */
  recipient?: { address: Address; name?: string };
};

// One modal for the whole app, opened from wherever the claim happened: the dashboard
// drops a rewards card as soon as it's emptied, which would take a modal inside it down
// too. `open` is kept apart from the offer so the dialog can animate out with its content.
type OfferState = { offer: MonolithStakeOffer | null; open: boolean };

let offerState: OfferState = { offer: null, open: false };
const offerListeners = new Set<() => void>();

function setOfferState(next: OfferState) {
  offerState = next;
  offerListeners.forEach((listener) => listener());
}

export function offerMonolithStake(offer: MonolithStakeOffer) {
  setOfferState({ offer, open: true });
}

export function closeMonolithStakeOffer() {
  setOfferState({ ...offerState, open: false });
}

export function subscribeMonolithStakeOffer(listener: () => void) {
  offerListeners.add(listener);
  return () => {
    offerListeners.delete(listener);
  };
}

export function getMonolithStakeOffer(): OfferState {
  return offerState;
}

const NO_OFFER: OfferState = { offer: null, open: false };

export function getServerMonolithStakeOffer(): OfferState {
  return NO_OFFER;
}
