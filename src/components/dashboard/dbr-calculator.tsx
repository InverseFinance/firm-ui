"use client";

import { useState } from "react";
import { useAccount } from "wagmi";
import { Calculator } from "lucide-react";
import { useDbrPrice } from "@/hooks/use-markets";
import { useAccountDbr } from "@/hooks/use-account-position";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { dbrCostForDuration, dbrDaysLeft } from "@/lib/firm-math";
import { formatDollar, formatPercent, formatRelativeDays, shortenNumber } from "@/lib/format";

const DAYS_PER_MONTH = 30.4375;
const DURATION_PRESETS = [3, 6, 12, 24];

function Field({
  label,
  value,
  onChange,
  suffix,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  suffix?: string;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>
      <div className="relative">
        <Input
          inputMode="decimal"
          placeholder="0"
          value={value}
          onChange={(e) => {
            const v = e.target.value;
            if (v === "" || /^\d*\.?\d*$/.test(v)) onChange(v);
          }}
          className="h-11 tabular-nums"
        />
        {suffix && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">
            {suffix}
          </span>
        )}
      </div>
    </div>
  );
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between py-1.5 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={strong ? "font-semibold tabular-nums text-primary" : "font-medium tabular-nums"}>{value}</span>
    </div>
  );
}

/** Two calculators tying DBR to loans: plan a loan's DBR need, and check runway. */
export function DbrCalculator() {
  const { isConnected } = useAccount();
  const dbrPrice = useDbrPrice();
  const account = useAccountDbr();
  const priceUsd = dbrPrice?.priceUsd ?? 0;

  // Plan-a-loan
  const [borrow, setBorrow] = useState("10000");
  const [days, setDays] = useState("365");
  const borrowNum = parseFloat(borrow) || 0;
  const durationDays = parseFloat(days) || 0;
  const dbrNeeded = dbrCostForDuration(borrowNum, durationDays);
  const dbrCostUsd = dbrNeeded * priceUsd;
  const fixedRate = (dbrPrice?.priceDola ?? 0) * 100;

  // Runway
  const [bal, setBal] = useState("");
  const [debt, setDebt] = useState("");
  const balNum = parseFloat(bal) || 0;
  const debtNum = parseFloat(debt) || 0;
  const runwayDays = dbrDaysLeft(balNum, debtNum);

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center gap-2">
        <Calculator className="size-4 text-primary" />
        <h2 className="text-lg font-semibold">DBR calculators</h2>
      </div>

      <Tabs defaultValue="plan">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="plan">Plan a loan</TabsTrigger>
          <TabsTrigger value="runway">Check runway</TabsTrigger>
        </TabsList>

        <TabsContent value="plan" className="space-y-4 pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Borrow amount" value={borrow} onChange={setBorrow} suffix="DOLA" />
            <Field label="For how long" value={days} onChange={setDays} suffix="days" />
          </div>
          <div className="flex flex-wrap gap-2">
            {DURATION_PRESETS.map((m) => {
              const presetDays = Math.round(m * DAYS_PER_MONTH);
              return (
                <button
                  key={m}
                  onClick={() => setDays(String(presetDays))}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    durationDays === presetDays
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {m === 12 ? "1 year" : m === 24 ? "2 years" : `${m} mo`}
                </button>
              );
            })}
          </div>
          <div className="rounded-lg border border-border/60 bg-background/40 p-4">
            <Row label="DBR needed" value={`${shortenNumber(dbrNeeded, 2)} DBR`} strong />
            <Row
              label="Estimated cost today"
              value={priceUsd > 0 ? formatDollar(dbrCostUsd, 2) : "—"}
            />
            <Row label="Fixed borrow rate" value={fixedRate > 0 ? `${formatPercent(fixedRate)} / yr` : "—"} />
          </div>
          <p className="text-xs text-muted-foreground">
            Borrowing {shortenNumber(borrowNum, 2)} DOLA for {shortenNumber(durationDays, 0)} day(s) burns{" "}
            {shortenNumber(dbrNeeded, 2)} DBR. Acquire at least that much (plus a buffer) to keep your rate fixed
            the whole time.
          </p>
        </TabsContent>

        <TabsContent value="runway" className="space-y-4 pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="DBR balance" value={bal} onChange={setBal} suffix="DBR" />
            <Field label="Current debt" value={debt} onChange={setDebt} suffix="DOLA" />
          </div>
          {isConnected && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setBal(account.balance > 0 ? account.balance.toFixed(2) : "0");
                setDebt(account.debt.toFixed(2));
              }}
            >
              Use my position
            </Button>
          )}
          <div className="rounded-lg border border-border/60 bg-background/40 p-4">
            <Row
              label="Runway"
              value={
                debtNum <= 0
                  ? "∞ (no debt)"
                  : !isFinite(runwayDays)
                    ? "∞"
                    : runwayDays <= 0
                      ? "Depleted"
                      : formatRelativeDays(runwayDays)
              }
              strong
            />
            <Row
              label="Daily burn"
              value={debtNum > 0 ? `${shortenNumber(debtNum / 365, 3)} DBR/day` : "—"}
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Runway = DBR balance ÷ daily burn. When it reaches zero your balance goes negative and your loan can be
            force-replenished at a premium.
          </p>
        </TabsContent>
      </Tabs>
    </Card>
  );
}
