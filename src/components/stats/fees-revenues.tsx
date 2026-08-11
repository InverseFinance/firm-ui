"use client";

import { useTheme } from "next-themes";
import { Activity, Flame, LineChart as LineChartIcon, Timer, TrendingUp } from "lucide-react";
import {
  useDbrEmissions,
  useDbrIssuance,
  useDbrComboHisto,
  useDbrHolders,
  useFirmPositions,
} from "@/hooks/use-firm-stats";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { TimeSeriesChart } from "@/components/stats/time-series-chart";
import { cn } from "@/lib/utils";
import { formatDollar, shortenNumber } from "@/lib/format";
import { useDbrPrice } from "@/hooks/use-markets";

function Metric({
  label,
  value,
  sub,
  loading,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  loading?: boolean;
  tone?: "success" | "destructive";
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-card p-4">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      {loading ? (
        <Skeleton className="mt-2 h-7 w-24" />
      ) : (
        <div
          className={cn(
            "mt-1 text-xl font-semibold tabular-nums",
            tone === "success" && "text-success",
            tone === "destructive" && "text-destructive",
          )}
        >
          {value}
        </div>
      )}
      {sub && !loading && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function ChartCard({
  title,
  icon: Icon,
  children,
}: {
  title: string;
  icon: typeof Flame;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Icon className="size-4" />
          </span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

const dbrFmt = (v: number) => `${shortenNumber(v, 1)}`;
const daysFmt = (v: number) => `${Math.round(v)}d`;
const priceFmt = (v: number) => formatDollar(v, 4, true);

export function FeesRevenues() {
  const { resolvedTheme } = useTheme();
  const dbrPrice = useDbrPrice();
  const priceUsd = dbrPrice?.priceUsd ?? 0;
  const { issuance, isLoading: issLoading } = useDbrIssuance();
  const { totals, isLoading: posLoading } = useFirmPositions();
  const { inventoryDays, isLoading: holdersLoading } = useDbrHolders();
  const { data: combo, isLoading: comboLoading } = useDbrComboHisto();

  // borrowers burn DBR at totalDebt DBR/year; stakers+auctions are issued issuance.total DBR/year
  const annualFeesDbr = totals.debt;
  const annualRevenueDbr = issuance.total;
  const annualFeesUsd = annualFeesDbr * priceUsd;
  const annualRevenueUsd = annualRevenueDbr * priceUsd;
  const netIssuance = annualRevenueDbr - annualFeesDbr;
  const netUsd = annualRevenueUsd - annualFeesUsd;

  const loading = issLoading || posLoading;
  const theme = resolvedTheme === "light" ? "light" : "dark";

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric
          label="Annualized Fees"
          value={formatDollar(annualFeesUsd, 2, true)}
          sub={`${shortenNumber(annualFeesDbr, 2)} DBR burned / year`}
          loading={posLoading}
          tone="success"
        />
        <Metric
          label="Annualized Revenue"
          value={formatDollar(annualRevenueUsd, 2, true)}
          sub={`${shortenNumber(annualRevenueDbr, 2)} DBR issued / year`}
          loading={issLoading}
        />
        <Metric
          label="DBR annualized net-issuance"
          value={`${shortenNumber(netIssuance, 2)} (${formatDollar(Math.abs(netUsd), 2, true)})`}
          sub={netIssuance >= 0 ? "Current policy: inflationary" : "Current policy: deflationary"}
          loading={loading}
        />
        <Metric
          label="DBR Inventory"
          value={`${Math.round(inventoryDays)} days`}
          sub="Held by users ÷ daily burn"
          loading={holdersLoading}
        />
      </div>

      <ChartCard title="Annualized DBR burn & issuance over time" icon={TrendingUp}>
        <TimeSeriesChart
          data={combo}
          isLoading={comboLoading}
          dualAxis
          series={[
            { key: "burn", name: "Annualized burn", color: "var(--color-destructive)", type: "area", axis: "left", format: dbrFmt },
            { key: "issuance", name: "Annualized issuance", color: "var(--color-primary)", type: "area", axis: "left", format: dbrFmt },
            { key: "circSupply", name: "DBR Circ. Supply", color: "#a78bfa", type: "line", axis: "left", format: dbrFmt },
            { key: "dbrPrice", name: "DBR Price", color: "#60a5fa", type: "line", axis: "right", format: priceFmt },
          ]}
        />
      </ChartCard>

      <ChartCard title="DBR Daily Net-Issuance Rate" icon={Activity}>
        <TimeSeriesChart
          data={combo}
          isLoading={comboLoading}
          series={[
            { key: "dailyNetIssuance", name: "Daily net issuance (DBR)", color: "var(--color-primary)", type: "area", split: true, format: dbrFmt },
          ]}
        />
      </ChartCard>

      <ChartCard title="FiRM Borrows & DBR Inventory days" icon={Timer}>
        <TimeSeriesChart
          data={combo}
          isLoading={comboLoading}
          dualAxis
          series={[
            { key: "burn", name: "FiRM Borrows (DOLA)", color: "var(--color-success)", type: "area", axis: "left", format: dbrFmt },
            { key: "totalUserDbrBalance", name: "Total user DBR holdings", color: "#3b82f6", type: "line", axis: "left", format: dbrFmt },
            { key: "inventory", name: "DBR Inventory (days)", color: "#fbbf24", type: "line", axis: "right", format: daysFmt },
          ]}
        />
      </ChartCard>

      <ChartCard title="FiRM revenues & fees (DefiLlama)" icon={LineChartIcon}>
        <iframe
          title="FiRM fees & revenue"
          className="h-[360px] w-full rounded-lg border border-border/60"
          src={`https://defillama.com/chart/protocol/inverse-finance-firm?mcap=false&tokenPrice=false&fees=true&revenue=true&events=false&tvl=false&include_pool2_in_tvl=true&include_staking_in_tvl=true&include_govtokens_in_tvl=true&theme=${theme}`}
        />
      </ChartCard>

      <p className="text-xs leading-relaxed text-muted-foreground">
        Borrowers consume (burn) DBR at a rate equal to their outstanding DOLA debt, one DBR per
        DOLA per year. New DBR is issued via streaming to INV stakers on FiRM, DSA (sDOLA), the
        classic DBR auction, jrDOLA and INV buybacks. There is no max supply.{" "}
        <a
          href="https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dbr#dbr-supply-and-issuance"
          target="_blank"
          rel="noreferrer"
          className="text-primary hover:underline"
        >
          DBR issuance documentation
        </a>
        .
      </p>
    </div>
  );
}
