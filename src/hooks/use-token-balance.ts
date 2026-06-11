"use client";

import { useAccount, useReadContract } from "wagmi";
import { formatUnits, type Address } from "viem";
import { ERC20_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";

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

export function useDolaBalance(): number {
  return useTokenBalance(ADDRESSES.DOLA as Address, 18);
}
