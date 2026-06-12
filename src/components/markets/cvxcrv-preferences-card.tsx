"use client";

import { useEffect, useState } from "react";
import { useReadContract } from "wagmi";
import { writeContract, waitForTransactionReceipt } from "@wagmi/core";
import type { Address } from "viem";
import { SlidersHorizontal } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { wagmiConfig } from "@/lib/wagmi";
import { F2_ESCROW_ABI, ST_CVX_CRV_ABI } from "@/config/abis";

const ST_CVX_CRV = "0xaa0C3f5F7DFD688C6E646F66CD2a6B66ACdbE434" as Address;

async function txSetRewardWeight(escrow: Address, percent: number) {
  const hash = await writeContract(wagmiConfig, {
    address: escrow,
    abi: F2_ESCROW_ABI,
    functionName: "setRewardWeight",
    args: [BigInt(Math.round(percent * 100))], // bps
  });
  await waitForTransactionReceipt(wagmiConfig, { hash });
  return hash;
}

/** cvxCRV reward split: CRV+CVX group vs crvUSD group (weight in bps on the escrow). */
export function CvxCrvPreferencesCard({ market, escrow }: { market: FirmMarket; escrow: Address | null }) {
  const [perc, setPerc] = useState<number | null>(null);

  const weightRead = useReadContract({
    address: ST_CVX_CRV,
    abi: ST_CVX_CRV_ABI,
    functionName: "userRewardWeight",
    args: escrow ? [escrow] : undefined,
    query: { enabled: !!escrow },
  });
  const currentWeight =
    weightRead.data !== undefined ? Number(weightRead.data as bigint) / 100 : null;

  useEffect(() => {
    if (currentWeight !== null && perc === null) setPerc(currentWeight);
  }, [currentWeight, perc]);

  const { run, isPending } = useFirmAction(() => weightRead.refetch());

  if (market.name !== "cvxCRV") return null;

  const value = perc ?? currentWeight ?? 0;
  const hasChanged = currentWeight !== null && value !== currentWeight;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <SlidersHorizontal className="size-4 text-primary" />
          Reward Preferences
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Staked cvxCRV can earn CRV+CVX, crvUSD, or a combination of both. By default the crvUSD
          weight is 0% (100% CRV+CVX).
        </p>
        {!escrow ? (
          <p className="text-sm text-muted-foreground">
            You can choose your reward preferences after making a deposit.
          </p>
        ) : weightRead.isLoading ? (
          <Skeleton className="h-10 w-full" />
        ) : (
          <>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">CRV+CVX {100 - value}%</span>
                <span className="text-muted-foreground">crvUSD {value}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={value}
                onChange={(e) => setPerc(parseInt(e.target.value, 10))}
                className="w-full accent-[var(--color-primary)]"
              />
            </div>
            <Button
              className="w-full"
              disabled={!hasChanged || isPending}
              onClick={() => run("Update reward weights", () => txSetRewardWeight(escrow, value))}
            >
              {isPending ? "Confirming…" : hasChanged ? "Update preferences" : "No change"}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
