// Exact Curve-pool math for DOLA-LP collaterals (isAleWithoutSwap markets).
// Ported from components/F2/ale/FirmBoostInfos.tsx (nonProxySwapGetters,
// estimateNonProxyAmount, getCollateralLpOutputFromDolaDeposit):
//  - deposit estimate:  pool.calc_token_amount(amounts, true) → LP minted
//  - withdraw estimate: pool.calc_withdraw_one_coin(lpAmount, dolaIndex) → DOLA out
//  - the DOLA coin index comes from the ALE market-helper: helper.markets(market)[1]
//  - sDOLA-paired pools convert DOLA→sDOLA on the way in and sDOLA→DOLA on the way out
//  - yearn-vault markets operate on the ROOT lp (market.rootLp) and convert
//    LP <-> vault shares via pricePerShare
import { readContract } from "@wagmi/core";
import { formatUnits, parseAbi, parseUnits, type Address } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import type { FirmMarket } from "@/types/firm";
import type { AleData } from "@/lib/firm-ale";

export const SDOLA_ADDRESS = "0xb45ad160634c528Cc3D2926d9807104FA3157305" as Address;

// classic & meta pools use a fixed-size amounts array, NG pools a dynamic one
const CRV_LP_CALC_ABI = parseAbi([
  "function calc_token_amount(uint256[2] amounts, bool is_deposit) view returns (uint256)",
  "function calc_withdraw_one_coin(uint256 amount, int128 i) view returns (uint256)",
]);
const CRV_NG_CALC_ABI = parseAbi([
  "function calc_token_amount(uint256[] amounts, bool is_deposit) view returns (uint256)",
  "function calc_withdraw_one_coin(uint256 amount, int128 i) view returns (uint256)",
]);

const ALE_MARKET_HELPER_ABI = parseAbi([
  "function markets(address) view returns ((address, uint256, uint256, address))",
]);

const ERC4626_ABI = parseAbi(["function convertToAssets(uint256 shares) view returns (uint256)"]);

/** sDOLA → DOLA exchange rate (≥ 1). */
export async function getSDolaExRate(): Promise<number> {
  const assets = (await readContract(wagmiConfig, {
    address: SDOLA_ADDRESS,
    abi: ERC4626_ABI,
    functionName: "convertToAssets",
    args: [parseUnits("1", 18)],
  })) as bigint;
  return Number(formatUnits(assets, 18));
}

/** Index of DOLA (or sDOLA) in the Curve pool, from the ALE market-helper config. */
async function getHelperDolaIndex(aleData: AleData, marketAddress: Address): Promise<bigint> {
  const data = (await readContract(wagmiConfig, {
    address: aleData.helper,
    abi: ALE_MARKET_HELPER_ABI,
    functionName: "markets",
    args: [marketAddress],
  })) as readonly [Address, bigint, bigint, Address];
  return data[1];
}

async function estimateNonProxyAmount(
  lp: Address,
  isNg: boolean,
  marketAddress: Address,
  amount: bigint, // DOLA/sDOLA to deposit, or LP to burn
  isDeposit: boolean,
  aleData: AleData,
): Promise<bigint> {
  const dolaIndex = await getHelperDolaIndex(aleData, marketAddress);
  if (isDeposit) {
    const amounts: [bigint, bigint] = dolaIndex === 1n ? [0n, amount] : [amount, 0n];
    return (await readContract(wagmiConfig, {
      address: lp,
      abi: isNg ? CRV_NG_CALC_ABI : CRV_LP_CALC_ABI,
      functionName: "calc_token_amount",
      args: [amounts, true],
    })) as bigint;
  }
  return (await readContract(wagmiConfig, {
    address: lp,
    abi: isNg ? CRV_NG_CALC_ABI : CRV_LP_CALC_ABI,
    functionName: "calc_withdraw_one_coin",
    args: [amount, dolaIndex],
  })) as bigint;
}

/**
 * Per-pool-type estimate, mirroring the legacy nonProxySwapGetters map.
 * Deposit: DOLA in → LP out. Withdraw: LP in → DOLA out.
 */
export async function nonProxySwapEstimate(
  market: FirmMarket,
  aleData: AleData,
  amount: bigint, // DOLA (deposit) or root-LP (withdraw), 18 decimals
  isDeposit: boolean,
  sDolaExRate?: number,
): Promise<bigint> {
  const lp = (market.rootLp || market.collateral) as Address;
  const type = market.nonProxySwapType || "nonProxySwap";
  const isNg = type.startsWith("nonProxySwapNG");
  const marketAddress = market.address as Address;

  if (type === "nonProxySwapNG-sDOLA") {
    const exRate = sDolaExRate ?? (await getSDolaExRate());
    if (!exRate) return 0n;
    if (isDeposit) {
      // the helper converts the DOLA to sDOLA before adding liquidity
      const amountInSDola = parseUnits(
        (Number(formatUnits(amount, 18)) / exRate).toFixed(10),
        18,
      );
      return estimateNonProxyAmount(lp, isNg, marketAddress, amountInSDola, true, aleData);
    }
    // withdraw: the pool pays out sDOLA — convert to DOLA
    const sDolaOut = await estimateNonProxyAmount(lp, isNg, marketAddress, amount, false, aleData);
    return parseUnits((Number(formatUnits(sDolaOut, 18)) * exRate).toFixed(10), 18);
  }

  return estimateNonProxyAmount(lp, isNg, marketAddress, amount, isDeposit, aleData);
}

/**
 * LP (or yv-LP vault shares) received for depositing `dolaAmount` DOLA.
 * Returns collateral units (vault shares for yearn markets).
 * Mirrors getCollateralLpOutputFromDolaDeposit.
 */
export async function getCollateralLpOutputFromDolaDeposit(
  market: FirmMarket,
  aleData: AleData,
  dolaAmount: number,
  sDolaExRate?: number,
  underlyingExRate?: number,
): Promise<number> {
  const rootLpAdded = await nonProxySwapEstimate(
    market,
    aleData,
    parseUnits(dolaAmount.toFixed(10), 18),
    true,
    sDolaExRate,
  );
  const rootLpNum = Number(formatUnits(rootLpAdded, 18));
  // yearn markets: convert underlying LP to vault shares
  return underlyingExRate && underlyingExRate !== 1 ? rootLpNum / underlyingExRate : rootLpNum;
}

/**
 * DOLA received for burning `collateralAmount` collateral (vault shares for
 * yearn markets — converted to root-LP first).
 */
export async function getDolaOutputFromLpWithdraw(
  market: FirmMarket,
  aleData: AleData,
  collateralAmount: number,
  sDolaExRate?: number,
  underlyingExRate?: number,
): Promise<number> {
  const lpInUnderlying =
    underlyingExRate && underlyingExRate !== 1 ? collateralAmount * underlyingExRate : collateralAmount;
  const dolaOut = await nonProxySwapEstimate(
    market,
    aleData,
    parseUnits(lpInUnderlying.toFixed(10), 18),
    false,
    sDolaExRate,
  );
  return Number(formatUnits(dolaOut, 18));
}
