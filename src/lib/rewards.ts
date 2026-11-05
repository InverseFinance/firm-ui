// Per-market claimable rewards: reads + claim txs.
// Ported from util/firm-extra.ts + components/F2/rewards/FirmRewardWrapper.tsx routing:
//   INV market            → escrow.claimable() (DBR), claim via escrow.claimDBR()
//   cvxCRV market         → stkCvxCrv.earned(escrow) → (token, amount)[], escrow.claim()
//   cvxFXS market         → fxs pool claimableRewards(escrow) → (token, amount)[], escrow.claim()
//   CVX market            → cvxCrvRewardPool.earned(escrow) + extra reward POOLS,
//                           claim via escrow.claimTo(account, extraRewardPools)
//   convexRewardsAddress  → pool.earned(escrow) = CRV, CVX ≈ CRV/999.9, extra reward tokens,
//                           claim via escrow.claim()
//   stakingRewardsToken   → escrow.claimable() (that token, ex: SWAN for sSwanUSD),
//                           claim via escrow.claim()
import {
  getAccount,
  getTransactionReceipt,
  readContract,
  writeContract,
  waitForTransactionReceipt,
} from "@wagmi/core";
import { erc20Abi, formatUnits, isAddressEqual, parseAbi, parseEventLogs, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import {
  CONVEX_REWARD_POOL_ABI,
  CVX_FXS_REWARDS_ABI,
  ERC20_ABI,
  F2_ESCROW_ABI,
  ST_CVX_CRV_ABI,
} from "@/config/abis";
import type { FirmMarket } from "@/types/firm";

const ST_CVX_CRV = "0xaa0C3f5F7DFD688C6E646F66CD2a6B66ACdbE434" as Address;
const CVX_STAKING_POOL = "0xCF50b810E57Ac33B91dCF525C6ddd9881B139332" as Address;
const CVX_FXS_REWARDS = "0x49b4d1dF40442f0C31b1BbAEA3EDE7c38e37E31a" as Address;

// Known reward tokens (address → display metadata + /api/prices key + logo).
// Image URLs ported from variables/images.ts in the legacy app.
export const REWARD_TOKENS: Record<
  string,
  { symbol: string; decimals: number; priceKey: string; image?: string }
> = {
  "0xd533a949740bb3306d119cc777fa900ba034cd52": { symbol: "CRV", decimals: 18, priceKey: "curve-dao-token", image: "https://assets.coingecko.com/coins/images/12124/small/Curve.png?1597369484" },
  "0x4e3fbd56cd56c3e72c1403e103b45db9da5b9d2b": { symbol: "CVX", decimals: 18, priceKey: "convex-finance", image: "https://assets.coingecko.com/coins/images/15585/small/convex.png?1621256328" },
  "0x62b9c7356a2dc64a1969e19c23e4f579f9810aa7": { symbol: "cvxCRV", decimals: 18, priceKey: "convex-crv", image: "https://assets.coingecko.com/coins/images/15586/small/convex-crv.png?1621255952" },
  "0xf939e0a03fb07f59a73314e73794be0e57ac1b4e": { symbol: "crvUSD", decimals: 18, priceKey: "crvusd", image: "https://assets.coingecko.com/coins/images/30118/standard/0xf939e0a03fb07f59a73314e73794be0e57ac1b4e.png?1721097561" },
  "0x3432b6a60d23ca0dfca7761b7ab56459d9c964d0": { symbol: "FXS", decimals: 18, priceKey: "frax-share", image: "https://assets.coingecko.com/coins/images/13423/small/Frax_Shares_icon.png?1679886947" },
  "0xfeef77d3f69374f66429c91d732a244f074bdf74": { symbol: "cvxFXS", decimals: 18, priceKey: "convex-fxs", image: "https://assets.coingecko.com/coins/images/29001/large/cvxfxs.png?1675872793" },
  "0xad038eb671c44b853887a7e32528fab35dc5d710": { symbol: "DBR", decimals: 18, priceKey: "dola-borrowing-right", image: "https://www.inverse.finance/assets/v2/dbr.webp" },
  "0x41d5d79431a913c4ae7d69a668ecdfe5ff9dfb68": { symbol: "INV", decimals: 18, priceKey: "inverse-finance", image: "https://www.inverse.finance/assets/inv-square-dark.jpeg" },
  "0x865377367054516e17014ccded1e7d814edc9ce4": { symbol: "DOLA", decimals: 18, priceKey: "dola-usd", image: "https://www.inverse.finance/assets/v2/dola-small.png" },
  // SwanDAO's gov token, priced by symbol (/api/prices lists the Monolith coin DAOs' tokens)
  "0xd0a32f6d4850f9d6df7d4f8f84af1fcd3cf993cc": { symbol: "SWAN", decimals: 18, priceKey: "SWAN", image: "https://www.swanusd.com/tokens/swan.svg" },
};

const DBR_ADDRESS = "0xAD038Eb671c44b853887A7E32528FaB35dC5D710" as Address;
const CVX_ADDRESS = "0x4e3FBD56CD56c3e72c1403e103b45Db9da5B9D2B" as Address;
const CRV_ADDRESS = "0xD533a949740bb3306d119CC777fa900bA034cd52" as Address;

// StakeDAO strategy markets (e.g. scrvUSD-sDOLA): the reward accountant exposes
// per-vault/per-account integrals; claimable CRV is the pending amount plus the
// not-yet-accounted delta. Ported from util/firm-extra.ts getStakedaoRewards.
const STAKEDAO_REWARDS_ABI = parseAbi([
  "function accounts(address vault, address account) view returns (uint128 balance, uint256 accountIntegral, uint256 pendingRewards)",
  "function vaults(address vault) view returns (uint256 integral, uint128 a, uint128 b, uint128 c, uint128 d, uint128 e, uint128 f)",
  "function SCALING_FACTOR() view returns (uint256)",
]);
// escrow's claim(address[]) overload used by StakeDAO strategy escrows
const STAKEDAO_ESCROW_CLAIM_ABI = parseAbi(["function claim(address[] tokens)"]);

export type ClaimableReward = {
  token: Address;
  symbol: string;
  decimals: number;
  priceKey: string;
  image?: string;
  balance: number;
  raw: bigint;
};

export type MarketRewards = {
  rewards: ClaimableReward[];
  // CVX market only: extra reward pool addresses, needed for claimTo
  extraRewardPools: Address[];
};

function toReward(token: Address, amountRaw: bigint): ClaimableReward {
  const meta = REWARD_TOKENS[token.toLowerCase()] || {
    symbol: `${token.slice(0, 6)}…`,
    decimals: 18,
    priceKey: "",
  };
  return { token, ...meta, raw: amountRaw, balance: Number(formatUnits(amountRaw, meta.decimals)) };
}

/** For tokens missing from REWARD_TOKENS, read symbol/decimals on-chain so we
 *  never display a bare address. Price lookup then falls back to the symbol key. */
async function resolveUnknownRewards(rewards: ClaimableReward[]): Promise<ClaimableReward[]> {
  return Promise.all(
    rewards.map(async (r) => {
      if (REWARD_TOKENS[r.token.toLowerCase()]) return r;
      try {
        const [symbol, decimals] = await Promise.all([
          readContract(wagmiConfig, { address: r.token, abi: ERC20_ABI, functionName: "symbol" }) as Promise<string>,
          readContract(wagmiConfig, { address: r.token, abi: ERC20_ABI, functionName: "decimals" }) as Promise<number>,
        ]);
        return { ...r, symbol, decimals, priceKey: symbol, balance: Number(formatUnits(r.raw, decimals)) };
      } catch {
        return r;
      }
    }),
  );
}

export async function fetchMarketRewards(market: FirmMarket, escrow: Address): Promise<MarketRewards> {
  const result = await fetchMarketRewardsRaw(market, escrow);
  const resolved = await resolveUnknownRewards(result.rewards);
  // merge duplicate tokens (e.g. minted CVX estimate + CVX paid as an extra reward)
  const merged = new Map<string, ClaimableReward>();
  for (const r of resolved) {
    const key = r.token.toLowerCase();
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, balance: prev.balance + r.balance, raw: prev.raw + r.raw } : r);
  }
  return { ...result, rewards: [...merged.values()] };
}

async function fetchMarketRewardsRaw(market: FirmMarket, escrow: Address): Promise<MarketRewards> {
  const none: MarketRewards = { rewards: [], extraRewardPools: [] };

  if (market.isInv) {
    const claimable = (await readContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "claimable",
    })) as bigint;
    return { ...none, rewards: [toReward(DBR_ADDRESS, claimable)] };
  }

  if (market.stakingRewardsToken) {
    const claimable = (await readContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "claimable",
    })) as bigint;
    return { ...none, rewards: [toReward(market.stakingRewardsToken as Address, claimable)] };
  }

  if (market.name === "cvxCRV") {
    const earned = (await readContract(wagmiConfig, {
      address: ST_CVX_CRV,
      abi: ST_CVX_CRV_ABI,
      functionName: "earned",
      args: [escrow],
    })) as readonly { token: Address; amount: bigint }[];
    return { ...none, rewards: earned.map((r) => toReward(r.token, r.amount)) };
  }

  if (market.name === "cvxFXS") {
    const earned = (await readContract(wagmiConfig, {
      address: CVX_FXS_REWARDS,
      abi: CVX_FXS_REWARDS_ABI,
      functionName: "claimableRewards",
      args: [escrow],
    })) as readonly { rewardToken: Address; amount: bigint }[];
    return { ...none, rewards: earned.map((r) => toReward(r.rewardToken, r.amount)) };
  }

  if (market.name === "CVX") {
    const [earned, extraLen] = await Promise.all([
      readContract(wagmiConfig, {
        address: CVX_STAKING_POOL,
        abi: CONVEX_REWARD_POOL_ABI,
        functionName: "earned",
        args: [escrow],
      }) as Promise<bigint>,
      readContract(wagmiConfig, {
        address: CVX_STAKING_POOL,
        abi: CONVEX_REWARD_POOL_ABI,
        functionName: "extraRewardsLength",
      }) as Promise<bigint>,
    ]);
    const extraRewardPools = (await Promise.all(
      Array.from({ length: Number(extraLen) }, (_, i) =>
        readContract(wagmiConfig, {
          address: CVX_STAKING_POOL,
          abi: CONVEX_REWARD_POOL_ABI,
          functionName: "extraRewards",
          args: [BigInt(i)],
        }),
      ),
    )) as Address[];
    // CVX staking rewards are paid in cvxCRV
    const CVXCRV = "0x62B9c7356A2Dc64a1969e19C23e4f579F9810Aa7" as Address;
    return { rewards: [toReward(CVXCRV, earned)], extraRewardPools };
  }

  if (market.isStakedaoStrategy && market.rewardAccountant && market.rewardVault) {
    const rewardsAddr = market.rewardAccountant as Address;
    const vault = market.rewardVault as Address;
    const [accountData, vaultData, scaling] = await Promise.all([
      readContract(wagmiConfig, {
        address: rewardsAddr,
        abi: STAKEDAO_REWARDS_ABI,
        functionName: "accounts",
        args: [vault, escrow],
      }) as Promise<readonly [bigint, bigint, bigint]>,
      readContract(wagmiConfig, {
        address: rewardsAddr,
        abi: STAKEDAO_REWARDS_ABI,
        functionName: "vaults",
        args: [vault],
      }) as Promise<readonly [bigint, bigint, bigint, bigint, bigint, bigint, bigint]>,
      readContract(wagmiConfig, {
        address: rewardsAddr,
        abi: STAKEDAO_REWARDS_ABI,
        functionName: "SCALING_FACTOR",
      }) as Promise<bigint>,
    ]);
    const [balance, accountIntegral, pendingRewards] = accountData;
    const vaultIntegral = vaultData[0];
    let claimable = pendingRewards;
    if (vaultIntegral > accountIntegral) {
      claimable += ((vaultIntegral - accountIntegral) * balance) / scaling;
    }
    return { ...none, rewards: [toReward(CRV_ADDRESS, claimable)] };
  }

  if (market.convexRewardsAddress) {
    const pool = market.convexRewardsAddress as Address;
    const [earned, extraLen] = await Promise.all([
      readContract(wagmiConfig, {
        address: pool,
        abi: CONVEX_REWARD_POOL_ABI,
        functionName: "earned",
        args: [escrow],
      }) as Promise<bigint>,
      readContract(wagmiConfig, {
        address: pool,
        abi: CONVEX_REWARD_POOL_ABI,
        functionName: "extraRewardsLength",
      }) as Promise<bigint>,
    ]);

    const rewards: ClaimableReward[] = [toReward(CRV_ADDRESS, earned)];
    // mint-formula simplification used by the legacy app: CVX minted ≈ CRV earned / 999.9
    rewards.push({ ...toReward(CVX_ADDRESS, 0n), balance: rewards[0].balance / 999.9 });

    // extra rewards: pool → rewardToken wrapper → underlying token + earned
    const extraPools = (await Promise.all(
      Array.from({ length: Number(extraLen) }, (_, i) =>
        readContract(wagmiConfig, {
          address: pool,
          abi: CONVEX_REWARD_POOL_ABI,
          functionName: "extraRewards",
          args: [BigInt(i)],
        }),
      ),
    )) as Address[];
    for (const extraPool of extraPools) {
      const [amount, wrapper] = await Promise.all([
        readContract(wagmiConfig, {
          address: extraPool,
          abi: CONVEX_REWARD_POOL_ABI,
          functionName: "earned",
          args: [escrow],
        }) as Promise<bigint>,
        readContract(wagmiConfig, {
          address: extraPool,
          abi: CONVEX_REWARD_POOL_ABI,
          functionName: "rewardToken",
        }) as Promise<Address>,
      ]);
      const token = (await readContract(wagmiConfig, {
        address: wrapper,
        abi: CONVEX_REWARD_POOL_ABI,
        functionName: "token",
      }).catch(() => wrapper)) as Address;
      rewards.push(toReward(token, amount));
    }
    return { ...none, rewards };
  }

  return none;
}

/** Claim all rewards of an escrow. Method + args mirror the legacy claim() routing. */
export async function txClaimRewards(
  market: FirmMarket,
  escrow: Address,
  extraRewardPools: Address[] = [],
): Promise<Hash> {
  const { address: account } = getAccount(wagmiConfig);
  if (!account) throw new Error("Wallet not connected");

  let hash: Hash;
  if (market.isInv) {
    hash = await writeContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "claimDBR",
    });
  } else if (market.isStakedaoStrategy) {
    // StakeDAO escrows use claim(address[]) — mirrors legacy claimStakedao
    hash = await writeContract(wagmiConfig, {
      address: escrow,
      abi: STAKEDAO_ESCROW_CLAIM_ABI,
      functionName: "claim",
      args: [[CVX_ADDRESS]],
    });
  } else if (extraRewardPools.length > 0) {
    hash = await writeContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "claimTo",
      args: [account, extraRewardPools],
    });
  } else {
    hash = await writeContract(wagmiConfig, {
      address: escrow,
      abi: F2_ESCROW_ABI,
      functionName: "claim",
    });
  }
  await waitForTransactionReceipt(wagmiConfig, { hash });
  return hash;
}

/** What a confirmed claim paid `account` in `token`, from the tx's Transfer logs. */
export async function fetchClaimedAmount(hash: Hash, token: Address, account: Address): Promise<bigint> {
  const receipt = await getTransactionReceipt(wagmiConfig, { hash });
  return parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: receipt.logs })
    .filter((log) => isAddressEqual(log.address, token) && isAddressEqual(log.args.to, account))
    .reduce((sum, log) => sum + log.args.value, 0n);
}
