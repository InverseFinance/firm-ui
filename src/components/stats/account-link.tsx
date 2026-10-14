"use client";

import { useEnsName } from "@/hooks/use-ens-name";
import { namedAddress } from "@/lib/format";
import { cn } from "@/lib/utils";

const shortAddr = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

/**
 * An address cell linking to Etherscan: our own name for it when we have one,
 * else its ENS name, else the short hex. The full address is on hover.
 */
export function AccountLink({ address }: { address: string }) {
  const known = namedAddress(address);
  // a name we already have makes the lookup pointless
  const ens = useEnsName(address, !known);
  const name = known || ens;
  return (
    <a
      href={`https://etherscan.io/address/${address}`}
      target="_blank"
      rel="noreferrer"
      title={address}
      className={cn(
        "inline-block max-w-[11rem] truncate align-middle text-xs text-primary hover:underline",
        !name && "font-mono",
      )}
    >
      {name || shortAddr(address)}
    </a>
  );
}
