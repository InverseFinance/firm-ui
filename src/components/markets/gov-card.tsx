"use client";

import { useState } from "react";
import { useReadContract } from "wagmi";
import { writeContract, waitForTransactionReceipt } from "@wagmi/core";
import { isAddress, zeroAddress, type Address } from "viem";
import { Vote, ExternalLink } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DelegateInput } from "@/components/markets/delegate-input";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { wagmiConfig } from "@/lib/wagmi";
import { F2_ESCROW_ABI, INV_ABI } from "@/config/abis";
import { ADDRESSES } from "@/config/addresses";
import { shortAddress } from "@/lib/format";

async function txDelegate(escrow: Address, delegatee: Address) {
  const hash = await writeContract(wagmiConfig, {
    address: escrow,
    abi: F2_ESCROW_ABI,
    functionName: "delegate",
    args: [delegatee],
  });
  await waitForTransactionReceipt(wagmiConfig, { hash });
  return hash;
}

export function GovCard({ market, escrow }: { market: FirmMarket; escrow: Address | null }) {
  const [input, setInput] = useState("");
  const isInv = !!market.isInv;

  // INV exposes delegates() on the token; other gov escrows expose delegatingTo().
  const invDelegate = useReadContract({
    address: ADDRESSES.INV,
    abi: INV_ABI,
    functionName: "delegates",
    args: escrow ? [escrow] : undefined,
    query: { enabled: !!escrow && isInv },
  });
  const escrowDelegate = useReadContract({
    address: escrow ?? undefined,
    abi: F2_ESCROW_ABI,
    functionName: "delegatingTo",
    query: { enabled: !!escrow && !isInv },
  });

  const read = isInv ? invDelegate : escrowDelegate;
  const delegate = read.data as Address | undefined;
  const { run, isPending } = useFirmAction(() => {
    setInput("");
    read.refetch();
  });

  if (!market.isGovTokenCollateral) return null;

  const validInput = isAddress(input);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Vote className="size-4 text-primary" />
          {market.underlying?.symbol || market.name} Governance Rights
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Governance tokens deposited on FiRM keep their voting power, your escrow holds them and
          can delegate.
        </p>

        {!escrow ? (
          <p className="text-sm text-muted-foreground">Deposit first to get a personal escrow.</p>
        ) : read.isLoading ? (
          <Skeleton className="h-9 w-full" />
        ) : (
          <>
            <div className="flex items-center justify-between rounded-lg bg-muted/40 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Currently delegating to</span>
              <span className="font-mono">
                {delegate && delegate !== zeroAddress ? shortAddress(delegate) : "No one"}
              </span>
            </div>
            <div className="flex items-start gap-2">
              <DelegateInput
                value={input}
                onChange={setInput}
                currentDelegate={delegate}
                disabled={isPending}
              />
              <Button
                className="shrink-0"
                disabled={!validInput || isPending}
                onClick={() => run("Change delegate", () => txDelegate(escrow, input as Address))}
              >
                {isPending ? "…" : "Delegate"}
              </Button>
            </div>
          </>
        )}

        {market.govLink && (
          <a
            href={market.govLink.startsWith("/") ? `https://www.inverse.finance${market.govLink}` : market.govLink}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
          >
            Go to governance <ExternalLink className="size-3" />
          </a>
        )}
      </CardContent>
    </Card>
  );
}
