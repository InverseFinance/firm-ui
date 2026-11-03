"use client";

import { useMemo } from "react";
import { useAccount, useBalance, useReadContract, useReadContracts } from "wagmi";
import { formatUnits, type Address } from "viem";
import { ERC20_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import type { FirmMarket } from "@/types/firm";

export function useTokenBalance(token?: Address, decimals = 18): number {
  const { address } = useAccount();
  const { data } = useReadContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!token, refetchInterval: 30_000 },
  });
  return data ? Number(formatUnits(data as bigint, decimals)) : 0;
}

/** Exact on-chain ERC20 balance (bigint) — for "Max" so the amount round-trips without overshoot. */
export function useTokenBalanceRaw(token?: Address): bigint {
  const { address } = useAccount();
  const { data } = useReadContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "balanceOf",
    args: address ? [address] : undefined,
    query: { enabled: !!address && !!token, refetchInterval: 30_000 },
  });
  return (data as bigint | undefined) ?? 0n;
}

/** What `spender` may pull of `token` from the connected wallet (undefined until read). */
export function useAllowance(token?: Address, spender?: Address): bigint | undefined {
  const { address } = useAccount();
  const { data } = useReadContract({
    address: token,
    abi: ERC20_ABI,
    functionName: "allowance",
    args: address && spender ? [address, spender] : undefined,
    query: { enabled: !!address && !!token && !!spender, refetchInterval: 30_000 },
  });
  return data as bigint | undefined;
}

export function useDolaBalance(): number {
  return useTokenBalance(ADDRESSES.DOLA as Address, 18);
}

/** Exact on-chain DOLA balance (for "Max" so the amount round-trips without overshoot). */
export function useDolaBalanceRaw(): bigint {
  return useTokenBalanceRaw(ADDRESSES.DOLA as Address);
}

/**
 * Connected wallet's balance of each market's collateral token, via one
 * multicall. Returns a map keyed by lowercased market address → token units.
 */
export function useCollateralBalances(markets: FirmMarket[]): Record<string, number> {
  const { address } = useAccount();
  const enabled = !!address && markets.length > 0;

  const { data } = useReadContracts({
    query: { enabled, refetchInterval: 60_000 },
    contracts: enabled
      ? markets.map((m) => ({
          address: m.collateral as Address,
          abi: ERC20_ABI,
          functionName: "balanceOf",
          args: [address!],
        }))
      : [],
  });

  return useMemo(() => {
    const map: Record<string, number> = {};
    if (!data) return map;
    markets.forEach((m, i) => {
      const raw = data[i]?.result as bigint | undefined;
      if (raw && raw > 0n) map[m.address.toLowerCase()] = Number(formatUnits(raw, m.decimals ?? 18));
    });
    return map;
  }, [data, markets]);
}

/** Native ETH balance of the connected wallet. */
export function useNativeBalance(): number {
  const { address } = useAccount();
  const { data } = useBalance({
    address,
    query: { enabled: !!address, refetchInterval: 30_000 },
  });
  return data ? Number(formatUnits(data.value, 18)) : 0;
}
