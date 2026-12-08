"use client";

import { useMemo } from "react";
import { useAccount, useReadContract, useReadContracts } from "wagmi";
import { formatUnits, zeroAddress, type Address } from "viem";
import { ERC20_ABI, F2_MARKET_ABI, F2_ESCROW_ABI, DBR_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import type { FirmMarket, FirmPosition, AccountDBR } from "@/types/firm";
import { ONE_DAY_MS } from "@/lib/firm-math";

/**
 * On-chain per-market position for the connected user, read directly from the
 * market + escrow + collateral ERC20 contracts via multicall.
 */
export function useAccountPosition(market?: FirmMarket): {
  position: FirmPosition;
  isLoading: boolean;
  refetch: () => void;
} {
  const { address } = useAccount();
  const decimals = market?.decimals ?? 18;

  const enabled = !!address && !!market;
  const marketAddr = market?.address as Address | undefined;
  const collateralAddr = market?.collateral as Address | undefined;

  const batch = useReadContracts({
    query: { enabled, refetchInterval: 30_000 },
    contracts: enabled
      ? [
          {
            address: marketAddr!,
            abi: F2_MARKET_ABI,
            functionName: "escrows",
            args: [address!],
          },
          {
            address: marketAddr!,
            abi: F2_MARKET_ABI,
            functionName: "debts",
            args: [address!],
          },
          {
            address: collateralAddr!,
            abi: ERC20_ABI,
            functionName: "balanceOf",
            args: [address!],
          },
        ]
      : [],
  });

  const escrow = batch.data?.[0]?.result as Address | undefined;
  const hasEscrow = !!escrow && escrow !== zeroAddress;

  const escrowBalance = useReadContract({
    address: escrow,
    abi: F2_ESCROW_ABI,
    functionName: "balance",
    query: { enabled: hasEscrow, refetchInterval: 30_000 },
  });

  const position = useMemo<FirmPosition>(() => {
    const debtRaw = (batch.data?.[1]?.result as bigint | undefined) ?? 0n;
    const walletRaw = (batch.data?.[2]?.result as bigint | undefined) ?? 0n;
    const depositRaw = (escrowBalance.data as bigint | undefined) ?? 0n;
    return {
      escrow: hasEscrow ? (escrow as Address) : null,
      deposits: Number(formatUnits(depositRaw, decimals)),
      debt: Number(formatUnits(debtRaw, 18)),
      collateralBalance: Number(formatUnits(walletRaw, decimals)),
      creditLimit: 0,
      withdrawalLimit: 0,
      depositsRaw: depositRaw,
      debtRaw,
      collateralBalanceRaw: walletRaw,
    };
  }, [batch.data, escrowBalance.data, hasEscrow, escrow, decimals]);

  return {
    position,
    isLoading: batch.isLoading || (hasEscrow && escrowBalance.isLoading),
    refetch: () => {
      batch.refetch();
      escrowBalance.refetch();
    },
  };
}

/** Account-wide DBR balance & burn, read from the DBR token contract. */
export function useAccountDbr(previewDebt?: number): AccountDBR {
  const { address } = useAccount();
  const enabled = !!address;

  const batch = useReadContracts({
    query: { enabled, refetchInterval: 30_000 },
    contracts: enabled
      ? [
          { address: ADDRESSES.DBR as Address, abi: DBR_ABI, functionName: "signedBalanceOf", args: [address!] },
          { address: ADDRESSES.DBR as Address, abi: DBR_ABI, functionName: "debts", args: [address!] },
        ]
      : [],
  });

  return useMemo<AccountDBR>(() => {
    const balRaw = (batch.data?.[0]?.result as bigint | undefined) ?? 0n;
    const debtRaw = (batch.data?.[1]?.result as bigint | undefined) ?? 0n;
    const balance = Number(formatUnits(balRaw, 18));
    const debt = previewDebt ?? Number(formatUnits(debtRaw, 18));
    const dailyBurn = debt > 0 ? debt / 365 : 0;
    const monthlyBurn = dailyBurn * 30.416;
    const daysLeft = dailyBurn > 0 ? balance / dailyBurn : Infinity;
    const expiryTimestamp =
      dailyBurn > 0 && isFinite(daysLeft) ? Date.now() + daysLeft * ONE_DAY_MS : null;
    const depletionPerc = isFinite(daysLeft) ? (daysLeft / 365) * 100 : 100;
    return {
      balance, balanceRaw: balRaw, debt, dailyBurn, monthlyBurn, expiryTimestamp, daysLeft, depletionPerc,
      isLoading: batch.isLoading,
    };
  }, [batch.data, batch.isLoading, previewDebt]);
}
