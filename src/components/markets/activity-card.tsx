"use client";

import { useQuery } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { History, ExternalLink } from "lucide-react";
import type { FirmMarket } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { fetchMarketActivity, type ActivityRow } from "@/lib/firm-events";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const TONE_STYLES: Record<ActivityRow["tone"], string> = {
  deposit: "text-success",
  borrow: "text-primary",
  repay: "text-foreground",
  withdraw: "text-warning",
  danger: "text-destructive",
};

export function ActivityCard({ market }: { market: FirmMarket }) {
  const { address, isConnected } = useAccount();

  const query = useQuery({
    queryKey: ["firm", "activity", market.address, address],
    enabled: !!address,
    queryFn: () => fetchMarketActivity(market, address!),
    staleTime: 60_000,
  });

  if (!isConnected) return null;

  const rows = query.data ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="size-4 text-primary" />
          My Activity
        </CardTitle>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            No activity in this market yet.
          </p>
        ) : (
          <div className="divide-y divide-border/50">
            {rows.map((r) => (
              <div
                key={r.txHash}
                className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <span className={cn("w-44 shrink-0 font-medium", TONE_STYLES[r.tone])}>
                    {r.name}
                  </span>
                  <span className="text-muted-foreground">
                    {r.parts.map((p, i) => (
                      <span key={i} className="tabular-nums">
                        {i > 0 && " · "}
                        {shortenNumber(p.amount, 4)} {p.symbol}
                      </span>
                    ))}
                  </span>
                </div>
                <a
                  href={`https://etherscan.io/tx/${r.txHash}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground hover:text-primary"
                >
                  {r.timestamp ? new Date(r.timestamp).toLocaleString() : "—"}
                  <ExternalLink className="size-3" />
                </a>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
