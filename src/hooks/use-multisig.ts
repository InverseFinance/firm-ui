"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { getBytecode, readContract } from "@wagmi/core";
import type { Address } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ADDRESSES } from "@/config/addresses";

// FiRM borrow controller: borrowing from a contract requires being whitelisted.
const CONTROLLER_ABI = [
  {
    type: "function",
    name: "contractAllowlist",
    stateMutability: "view",
    inputs: [{ type: "address" }],
    outputs: [{ type: "bool" }],
  },
] as const;

// Gnosis-Safe-like multisigs expose getOwners().
export const MULTISIG_ABI = [
  { type: "function", name: "getOwners", stateMutability: "view", inputs: [], outputs: [{ type: "address[]" }] },
] as const;

export type MultisigInfo = {
  /** the connected address has bytecode → it's a smart contract / smart account */
  hasCode: boolean;
  /** looks like a Gnosis Safe / multisig (exposes getOwners), or connected via the Safe app */
  isMultisig: boolean;
  /** whitelisted on the market's borrow controller (contracts may borrow only if so) */
  isWhitelisted: boolean;
  /** connected through the Gnosis Safe app connector */
  isSafeConnector: boolean;
  /** has code but isn't a recognized multisig (some other smart-contract wallet) */
  isProbablySmartAccount: boolean;
};

/**
 * Mirrors the legacy useMultisig: on FiRM, borrowing from a contract is blocked
 * unless the contract is whitelisted on the borrow controller. Detects Safe/
 * multisig wallets so the UI can show the right guidance.
 */
export function useMultisig(borrowController?: string): MultisigInfo {
  const { address, connector } = useAccount();
  const isSafeConnector = connector?.id === "safe";
  const controller = (borrowController || ADDRESSES.f2controller) as Address;

  const { data } = useQuery({
    queryKey: ["multisig", address, controller],
    enabled: !!address,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const acc = address as Address;
      const code = await getBytecode(wagmiConfig, { address: acc });
      const hasCode = !!code && code !== "0x";

      let isMultisig = false;
      if (hasCode) {
        try {
          const owners = await readContract(wagmiConfig, {
            address: acc,
            abi: MULTISIG_ABI,
            functionName: "getOwners",
          });
          isMultisig = Array.isArray(owners);
        } catch {
          isMultisig = false;
        }
      }

      let isWhitelisted = false;
      try {
        isWhitelisted = (await readContract(wagmiConfig, {
          address: controller,
          abi: CONTROLLER_ABI,
          functionName: "contractAllowlist",
          args: [acc],
        })) as boolean;
      } catch {
        isWhitelisted = false;
      }

      return { hasCode, isMultisig, isWhitelisted };
    },
  });

  const hasCode = data?.hasCode ?? false;
  const isMultisig = isSafeConnector || (data?.isMultisig ?? false);
  const isWhitelisted = data?.isWhitelisted ?? false;

  return {
    hasCode,
    isMultisig,
    isWhitelisted,
    isSafeConnector,
    isProbablySmartAccount: hasCode && !isMultisig,
  };
}
