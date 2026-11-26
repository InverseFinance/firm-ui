"use client";

// "Deposit on behalf": the market's deposit(address user, uint256 amount) pulls
// the collateral from the connected wallet into another account's escrow (the
// market creates it if needed). Nothing comes back from that, so the recipient
// is resolved and echoed before the deposit can go out.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getAddress, isAddress, zeroAddress, type Address } from "viem";
import { normalize } from "viem/ens";
import { mainnet } from "viem/chains";
import { useEnsAddress } from "wagmi";
import { getBytecode, readContract } from "@wagmi/core";
import { AlertTriangle, CheckCircle2, Loader2, UserRoundPlus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useEnsName } from "@/hooks/use-ens-name";
import { MULTISIG_ABI } from "@/hooks/use-multisig";
import { namedAddress } from "@/lib/format";
import { wagmiConfig } from "@/lib/wagmi";
import { cn } from "@/lib/utils";

export type Recipient =
  | { status: "empty" | "typing" | "invalid" | "resolving" | "unresolved" | "failed" }
  | { status: "ok"; address: Address; name?: string; isSelf: boolean };

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/** An ENS-looking input in normalized form, or null when it isn't one. */
function ensNameOf(value: string): string | null {
  if (!/^[^\s/]+\.[a-z]{2,}$/i.test(value)) return null;
  try {
    return normalize(value);
  } catch {
    return null;
  }
}

/** Turns the typed recipient (an address or an ENS name) into an address to deposit to. */
export function useRecipient(input: string, account?: string): Recipient {
  const value = input.trim();
  // names resolve, and half-typed input gets flagged, once typing pauses
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), 400);
    return () => clearTimeout(id);
  }, [value]);
  const typing = settled !== value;
  const isHex = isAddress(value);
  const ensName = isHex ? null : ensNameOf(value);
  const resolved = useEnsAddress({
    name: ensName ?? undefined,
    chainId: mainnet.id,
    query: { enabled: !!ensName && !typing },
  });
  // a pasted address gets a name back when it has one, as a check on the paste
  const known = isHex ? namedAddress(value) : "";
  const reverse = useEnsName(isHex ? value : undefined, isHex && !known);
  const isSelf = (a: Address) => !!account && a.toLowerCase() === account.toLowerCase();

  if (!value) return { status: "empty" };
  if (isHex) {
    if (value.toLowerCase() === zeroAddress) return { status: "invalid" };
    const address = getAddress(value);
    return { status: "ok", address, name: known || reverse || undefined, isSelf: isSelf(address) };
  }
  if (typing) return { status: ensName ? "resolving" : "typing" };
  if (!ensName) return { status: "invalid" };
  if (resolved.isLoading) return { status: "resolving" };
  if (resolved.isError) return { status: "failed" };
  if (!resolved.data || resolved.data === zeroAddress) return { status: "unresolved" };
  return { status: "ok", address: resolved.data, name: ensName, isSelf: isSelf(resolved.data) };
}

/**
 * Whether the recipient can actually use the position: only the recipient can
 * withdraw, and a contract that can't call the market leaves the collateral stuck.
 * Safes (getOwners) and EIP-7702 accounts can.
 */
export function useIsBareContract(address: Address | undefined): boolean {
  const { data } = useQuery({
    queryKey: ["recipient-is-bare-contract", address],
    enabled: !!address,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async () => {
      const code = await getBytecode(wagmiConfig, { address: address! });
      if (!code || code === "0x" || code.startsWith("0xef0100")) return false;
      try {
        await readContract(wagmiConfig, { address: address!, abi: MULTISIG_ABI, functionName: "getOwners" });
        return false;
      } catch {
        return true;
      }
    },
  });
  return !!data;
}

/** Why the typed recipient isn't an address yet, if it isn't: nothing while it's fine or empty. */
export function RecipientProblem({ recipient, input }: { recipient: Recipient; input: string }) {
  return recipient.status === "resolving" ? (
    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <Loader2 className="size-3.5 animate-spin" /> Resolving the name…
    </p>
  ) : recipient.status === "unresolved" ? (
    <p className="text-xs text-destructive">That name doesn&apos;t point to an address.</p>
  ) : recipient.status === "failed" ? (
    <p className="text-xs text-destructive">Couldn&apos;t resolve the name. Try again or paste the address.</p>
  ) : recipient.status === "invalid" ? (
    <p className="text-xs text-destructive">
      {/^0x[0-9a-f]{40}$/i.test(input.trim())
        ? "That address fails its checksum, check it was copied in full."
        : "Enter a full address (0x…) or an ENS name."}
    </p>
  ) : null;
}

export function DepositOnBehalf({
  enabled,
  onToggle,
  input,
  onInput,
  recipient,
  isWethMarket,
}: {
  enabled: boolean;
  onToggle: (v: boolean) => void;
  input: string;
  onInput: (v: string) => void;
  recipient: Recipient;
  isWethMarket: boolean;
}) {
  const ok = recipient.status === "ok" ? recipient : null;
  const isBareContract = useIsBareContract(ok && !ok.isSelf ? ok.address : undefined);
  return (
    <div className="rounded-xl border border-border/70 bg-muted/30 px-4 py-3">
      <label className="flex cursor-pointer items-center gap-2">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => onToggle(e.target.checked)}
          className="size-4 accent-[var(--color-primary)]"
        />
        <span className="flex items-center gap-1.5 text-sm font-extrabold">
          <UserRoundPlus className="size-4 text-primary" />
          Deposit on behalf of another account
        </span>
      </label>

      {enabled && (
        <div className="mt-3 space-y-2">
          <Input
            placeholder="Recipient address (0x…) or ENS name"
            value={input}
            onChange={(e) => onInput(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
          />

          {ok ? (
            <p className={cn("flex items-start gap-1.5 text-xs", ok.isSelf ? "text-warning" : "text-success")}>
              {ok.isSelf ? (
                <AlertTriangle className="mt-px size-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="mt-px size-3.5 shrink-0" />
              )}
              <span>
                {ok.isSelf ? (
                  "That's your own account, so this is a regular deposit."
                ) : (
                  <>
                    Deposits into the position of{" "}
                    <span className="font-semibold">{ok.name ?? short(ok.address)}</span>
                    {ok.name && <span className="font-mono"> ({short(ok.address)})</span>}
                  </>
                )}
              </span>
            </p>
          ) : (
            <RecipientProblem recipient={recipient} input={input} />
          )}

          {isBareContract && (
            <p className="flex items-start gap-1.5 text-xs text-warning">
              <AlertTriangle className="mt-px size-3.5 shrink-0" />
              <span>
                This address is a smart contract. Unless it can call the market itself, nobody will be able to
                withdraw this collateral.
              </span>
            </p>
          )}

          <p className="text-xs text-muted-foreground">
            The collateral goes into the recipient&apos;s position and only they can withdraw it.
            {isWethMarket && " Deposits on behalf use WETH."}
          </p>
        </div>
      )}
    </div>
  );
}
