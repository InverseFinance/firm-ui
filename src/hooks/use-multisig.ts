"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { getBytecode, readContract } from "@wagmi/core";
import type { Address } from "viem";
import { wagmiConfig } from "@/lib/wagmi";
import { ADDRESSES } from "@/config/addresses";
import { useSafeAccount } from "@/lib/safe";
import { canBatchQuery, isSafeConnector as isSafeConnection } from "@/lib/tx-send";
import { delegationOf } from "@/lib/eip7702";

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
  /**
   * an EOA with an EIP-7702 delegation: the contract its code points to. A smart
   * account to the borrow controller, though it still signs with its own key
   */
  delegatedTo?: Address;
  /** looks like a Gnosis Safe / multisig (exposes getOwners), or connected via the Safe app */
  isMultisig: boolean;
  /** whitelisted on the market's borrow controller (contracts may borrow only if so) */
  isWhitelisted: boolean;
  /** connected as a Safe: in Safe{Wallet}'s iframe, or the wallet list's Safe over WalletConnect */
  isSafeConnector: boolean;
  /** has code but isn't a recognized multisig (some other smart-contract wallet) */
  isProbablySmartAccount: boolean;
  /** a Safe multisig (it answers getThreshold and nonce), or connected as one */
  isSafe: boolean;
  /** signatures it takes to execute one of its transactions, when it's a Safe */
  safeThreshold?: number;
  /**
   * signs FiRM's EIP-712 permits with its own key, as the market contracts verify
   * them (ecrecover): an EOA, EIP-7702-delegated or not. A Safe or another smart
   * wallet can't, so the helper's and the ALE's "on behalf" flows don't work for it
   */
  canSignPermits: boolean;
};

/** Whether the connected wallet batches calls into one transaction (see lib/tx-send): undefined until it's known. */
export function useCanBatch(): boolean | undefined {
  const { address, connector } = useAccount();
  const { data } = useQuery({ ...canBatchQuery(connector, address), enabled: !!address && !!connector });
  return data;
}

/**
 * useMultisig's read of an account: its code, the delegation an EIP-7702 EOA has,
 * whether it answers getOwners, and whether the borrow controller allowlists it.
 * Shared with a read made just before an action (see lib/poa).
 */
export const multisigQuery = (address: Address | undefined, controller: Address = ADDRESSES.f2controller as Address) => ({
  queryKey: ["multisig", address, controller],
  staleTime: 5 * 60_000,
  retry: false,
  queryFn: async () => {
    const acc = address as Address;
    const code = await getBytecode(wagmiConfig, { address: acc });
    const hasCode = !!code && code !== "0x";
    const delegatedTo = delegationOf(code);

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

    return { hasCode, delegatedTo, isMultisig, isWhitelisted };
  },
});

/**
 * Mirrors the legacy useMultisig: on FiRM, borrowing from a contract is blocked
 * unless the contract is whitelisted on the borrow controller. Detects Safe/
 * multisig wallets so the UI can show the right guidance.
 */
export function useMultisig(borrowController?: string): MultisigInfo {
  const { address, connector } = useAccount();
  const isSafeConnector = isSafeConnection(connector);
  const { safe } = useSafeAccount(address);
  const controller = (borrowController || ADDRESSES.f2controller) as Address;

  const { data } = useQuery({ ...multisigQuery(address, controller), enabled: !!address });

  const hasCode = data?.hasCode ?? false;
  const isSafe = isSafeConnector || !!safe;
  const isMultisig = isSafe || (data?.isMultisig ?? false);
  const isWhitelisted = data?.isWhitelisted ?? false;

  return {
    hasCode,
    delegatedTo: data?.delegatedTo,
    isMultisig,
    isWhitelisted,
    isSafeConnector,
    isProbablySmartAccount: hasCode && !isMultisig,
    isSafe,
    safeThreshold: safe?.threshold,
    canSignPermits: !isSafe && (!hasCode || !!data?.delegatedTo),
  };
}
