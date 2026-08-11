// sINV (staked INV) — an ERC4626 vault over INV. Stake mints sINV shares whose
// exchange rate rises as DBR revenue accrues; unstaking burns them back to INV.
import { writeContract, waitForTransactionReceipt } from "@wagmi/core";
import { parseAbi, parseUnits, type Address, type Hash } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ensureAllowance, requireAccount } from "@/lib/firm-tx";
import { ADDRESSES } from "@/config/addresses";

export const SINV = ADDRESSES.sInv as Address;
const INV = ADDRESSES.INV as Address;

export const SINV_ABI = parseAbi([
  "function asset() view returns (address)",
  "function balanceOf(address) view returns (uint256)",
  "function totalAssets() view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function convertToShares(uint256 assets) view returns (uint256)",
  "function deposit(uint256 assets, address receiver) returns (uint256)",
  "function withdraw(uint256 assets, address receiver, address owner) returns (uint256)",
  "function redeem(uint256 shares, address receiver, address owner) returns (uint256)",
]);

async function confirm(hash: Hash): Promise<Hash> {
  await waitForTransactionReceipt(wagmiConfig, { hash });
  return hash;
}

/** Stake INV into sINV (approves the vault first if needed). */
export async function txStakeInv(amount: string): Promise<Hash> {
  const account = requireAccount();
  const assets = parseUnits(amount || "0", 18);
  await ensureAllowance(INV, SINV, assets);
  return confirm(
    await writeContract(wagmiConfig, {
      address: SINV,
      abi: SINV_ABI,
      functionName: "deposit",
      args: [assets, account],
    }),
  );
}

/**
 * Unstake back to INV. A full exit redeems the exact share balance so no dust is
 * left behind; a partial exit withdraws the INV amount asked for.
 */
export async function txUnstakeInv(amount: string, isMax: boolean, sharesRaw: bigint): Promise<Hash> {
  const account = requireAccount();
  if (isMax) {
    return confirm(
      await writeContract(wagmiConfig, {
        address: SINV,
        abi: SINV_ABI,
        functionName: "redeem",
        args: [sharesRaw, account, account],
      }),
    );
  }
  const assets = parseUnits(amount || "0", 18);
  return confirm(
    await writeContract(wagmiConfig, {
      address: SINV,
      abi: SINV_ABI,
      functionName: "withdraw",
      args: [assets, account, account],
    }),
  );
}
