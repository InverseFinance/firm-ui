"use client";

import { useState } from "react";
import { CalendarPlus } from "lucide-react";
import type { FirmMarket, FirmPosition } from "@/types/firm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ExtendLoanModal } from "@/components/markets/extend-loan-modal";
import { shortenNumber } from "@/lib/format";

/** Buy DBR runway for the existing debt of this market, paid by borrowing the cost. */
export function ExtendLoanCard({
  market,
  position,
  onDone,
}: {
  market: FirmMarket;
  position: FirmPosition;
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const debt = position.debt;

  if (debt <= 0 || market.borrowPaused || market.isPhasingOut) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <CalendarPlus className="size-4 text-primary" />
          Extend your loan
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Buy DBR to cover your {shortenNumber(debt, 2)} DOLA debt for a chosen duration — the cost is borrowed
          and added to your debt, all in one transaction.
        </p>
        <Button className="w-full" onClick={() => setOpen(true)}>
          Extend loan
        </Button>
      </CardContent>
      <ExtendLoanModal market={market} position={position} open={open} onOpenChange={setOpen} onDone={onDone} />
    </Card>
  );
}
