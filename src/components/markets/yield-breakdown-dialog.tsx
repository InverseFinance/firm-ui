"use client";

import { useState, useCallback, useEffect } from "react";
import { TrendingUp, Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AssetIcon } from "@/components/markets/asset-icon";
import { PointsBadge } from "@/components/markets/points-badge";
import { TooltipProvider } from "@/components/ui/tooltip";
import { InfoTip } from "@/components/markets/info-tip";
import { formatDollar, formatLeverage, formatPercent, shortenNumber } from "@/lib/format";
import { activeMerklBorrowApr, estimatedLeverage } from "@/lib/firm-math";
import { cn } from "@/lib/utils";
import type { FirmMarket } from "@/types/firm";
import type { PortfolioPosition } from "@/hooks/use-portfolio";

// ---------- helpers ----------

function getMonthlyUsdYield(depositsUsd: number, totalApy: number): number {
  return (depositsUsd * totalApy) / 100 / 12;
}

export type YieldRow = PortfolioPosition & {
  totalApy: number;
  monthlyUsdYield: number;
  monthlyDbrBurn: number;
  monthlyDbrBurnUsd: number;
  /** Merkl borrow incentive earned on this market's debt, as a monthly credit
   *  against the DBR cost. Zero unless a campaign is live. */
  monthlyMerklUsd: number;
  monthlyNetUsdYield: number;
  /** yield APY minus the annualised DBR cost; null when there's no ref price */
  netApy: number | null;
  /** same net figure over equity (deposits − debt) rather than deposits, so a
   *  looped position shows the leveraged return on the capital actually at risk */
  equityNetApy: number | null;
  /** deposits ÷ equity — 1x is unlevered, 4x means three quarters of the
   *  position is borrowed. Null when equity is non-positive. */
  leverage: number | null;
};

export function buildYieldRows(
  positions: PortfolioPosition[],
  dbrRefPrice: number | null,
): YieldRow[] {
  return positions
    .filter((p) => p.depositsUsd > 1 || p.debt > 1)
    .map((p) => {
      const totalApy = (p.market.supplyApy || 0) + (p.market.extraApy || 0);
      const monthlyUsdYield = getMonthlyUsdYield(p.depositsUsd, totalApy);
      const monthlyDbrBurn = p.debt / 12;
      const monthlyDbrBurnUsd = dbrRefPrice ? monthlyDbrBurn * dbrRefPrice : 0;
      // a Merkl borrow incentive is paid on the debt, so it offsets the DBR cost
      // rather than adding to the collateral's yield. Because it scales with
      // debt it grows with leverage on its own, and both net figures below pick
      // that up without any leverage term of their own.
      const monthlyMerklUsd = (p.debt * activeMerklBorrowApr(p.market)) / 100 / 12;
      const monthlyNetUsdYield = dbrRefPrice
        ? monthlyUsdYield - monthlyDbrBurnUsd + monthlyMerklUsd
        : 0;
      // net-APY is the net monthly figure annualised over the deposits; without
      // deposits there's nothing to express it against
      const netApy =
        dbrRefPrice && p.depositsUsd > 0
          ? ((monthlyNetUsdYield * 12) / p.depositsUsd) * 100
          : null;
      // equity = what's left after repaying the debt (DOLA treated as $1, as
      // everywhere else here). Non-positive equity means the position is under
      // water, and a return on it wouldn't mean anything.
      const equityUsd = p.depositsUsd - p.debt;
      const equityNetApy =
        dbrRefPrice && equityUsd > 0 ? ((monthlyNetUsdYield * 12) / equityUsd) * 100 : null;
      const leverage = estimatedLeverage(p.depositsUsd, p.debt);
      return {
        ...p,
        totalApy,
        monthlyUsdYield,
        monthlyDbrBurn,
        monthlyDbrBurnUsd,
        monthlyMerklUsd,
        monthlyNetUsdYield,
        netApy,
        equityNetApy,
        leverage,
      };
    });
}

// ---------- local-storage for dbr ref price ----------

const DBR_REF_KEY = (account: string) => `dbr-user-ref-price-${account.toLowerCase()}`;

function readDbrRefPrice(account: string | undefined): number | null {
  if (!account) return null;
  try {
    const raw = localStorage.getItem(DBR_REF_KEY(account));
    if (!raw) return null;
    const v = parseFloat(raw);
    return isNaN(v) ? null : v;
  } catch {
    return null;
  }
}

function saveDbrRefPrice(account: string, value: number) {
  try {
    localStorage.setItem(DBR_REF_KEY(account), String(value));
  } catch {
    /* ignore storage errors */
  }
}

// ---------- hooks ----------

export function useDbrRefPrice(account: string | undefined) {
  const [price, setPrice] = useState<number | null>(() => readDbrRefPrice(account));

  // sync when account changes
  useEffect(() => {
    setPrice(readDbrRefPrice(account));
  }, [account]);

  const save = useCallback(
    (v: number) => {
      if (!account) return;
      saveDbrRefPrice(account, v);
      setPrice(v);
    },
    [account],
  );

  return { dbrRefPrice: price, saveDbrRefPrice: save };
}

// ---------- sub-dialog: set DBR ref price ----------

export function DbrRefPriceDialog({
  open,
  onOpenChange,
  currentRefPrice,
  liveDbrPrice,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  currentRefPrice: number | null;
  liveDbrPrice: number;
  onSave: (v: number) => void;
}) {
  const [input, setInput] = useState(currentRefPrice ? String(currentRefPrice) : "");

  // reset input when dialog opens
  useEffect(() => {
    if (open) setInput(currentRefPrice ? String(currentRefPrice) : "");
  }, [open, currentRefPrice]);

  const parsed = parseFloat(input);
  const valid = !isNaN(parsed) && parsed > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>DBR price reference</DialogTitle>
          <DialogDescription>
            Set a <span className="font-semibold text-foreground">DBR reference price</span> that
            will be used to calculate your net-yield. This is typically the price at which you
            bought your DBR.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <Input
            placeholder="Reference DBR price, example: 0.05"
            value={input}
            onChange={(e) =>
              setInput(
                e.target.value
                  .replace(/[^0-9.]/g, "")
                  .replace(/(\..*)\./g, "$1"),
              )
            }
          />
          <button
            type="button"
            className="text-sm text-muted-foreground underline hover:text-foreground"
            onClick={() => setInput(parseFloat(liveDbrPrice.toFixed(4)).toString())}
          >
            Use current market price ({shortenNumber(liveDbrPrice, 4, true)})
          </button>

          {valid && (
            <p className="text-sm text-muted-foreground">
              Equivalent fixed borrow rate:{" "}
              <span className="font-semibold text-foreground">
                {shortenNumber(parsed * 100, 2)}%
              </span>
            </p>
          )}

          <Button
            className="w-full"
            disabled={!valid}
            onClick={() => {
              onSave(parsed);
              onOpenChange(false);
            }}
          >
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- yield table ----------

/** Placeholder shown in the cost / net columns until a DBR ref price exists. */
function NoRefPrice() {
  return <span className="whitespace-nowrap text-xs italic text-muted-foreground">ref price not set</span>;
}

/** Column header carrying its own definition — these numbers are all derived, so
 *  each one is worth being able to check without leaving the table. */
function ColHeader({ label, hint, last }: { label: string; hint: string; last?: boolean }) {
  return (
    <th className={cn("pb-2 font-medium", !last && "pr-4")}>
      <span className="inline-flex items-center gap-1 whitespace-nowrap">
        {label}
        <InfoTip label={label} hint={hint} />
      </span>
    </th>
  );
}

function YieldTable({ rows, dbrRefPrice }: { rows: YieldRow[]; dbrRefPrice: number | null }) {
  const hasRefPrice = !!dbrRefPrice;
  return (
    <TooltipProvider delayDuration={200}>
      <div className="w-full overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <ColHeader
                label="Market"
                hint="The FiRM market this position sits in. Only markets where you currently earn yield or carry debt are listed."
              />
              <ColHeader
                label="Deposits"
                hint="Current value of your collateral in this market, at the market's oracle price."
              />
              <ColHeader
                label="APY"
                hint="What the collateral itself earns, its supply APY plus any extra reward APY. Borrowing costs aren't deducted here."
              />
              <ColHeader
                label="Monthly Yield"
                hint="Deposits × APY ÷ 12, what the collateral earns in a month, before borrowing costs."
              />
              <ColHeader
                label="Monthly Cost"
                hint="The DBR this debt burns in a month (debt ÷ 12), priced at your DBR reference price. Any Merkl borrow rewards are shown underneath as a credit against it, since they're earned on the debt rather than the collateral."
              />
              <ColHeader
                label="Monthly Net-Yield"
                hint="Monthly yield minus monthly cost, plus any Merkl borrow rewards — what the position actually nets per month."
              />
              {/* <th className="pb-2 font-medium">Net-APY</th> */}
              <ColHeader
                label="Est. Leverage"
                hint="Deposits ÷ equity, where equity is deposits minus debt. 1x is unlevered; 4x means three quarters of the position is borrowed. An estimate: it uses current oracle prices and counts DOLA at $1."
              />
              <ColHeader
                label="Net Equity APY"
                hint="Net yield annualised over your equity instead of your deposits, the return on the capital actually at risk, so leverage is reflected in it. Includes any Merkl borrow rewards, which grow with leverage because they're paid on the debt. Equity counts DOLA at $1."
                last
              />
            </tr>
          </thead>
          <tbody>
            {rows
              .filter((r) => r.monthlyUsdYield > 0 || r.debt > 1)
              .map((r) => (
                <tr key={r.market.address} className="border-b border-border/40">
                  <td className="py-2.5 pr-4">
                    <div className="flex items-center gap-2">
                      <AssetIcon market={r.market} size={22} />
                      <span className="font-medium">{r.market.name}</span>
                    </div>
                  </td>
                  <td className="py-2.5 pr-4 tabular-nums">
                    {formatDollar(r.depositsUsd, 0)}
                  </td>
                  <td className="py-2.5 pr-4 tabular-nums">
                    {r.totalApy > 0 ? (
                      <span className="text-success">{formatPercent(r.totalApy)}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2.5 pr-4 tabular-nums">
                    {r.monthlyUsdYield > 0 ? (
                      <span className="text-success">{formatDollar(r.monthlyUsdYield, 0)}</span>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="py-2.5 pr-4 tabular-nums">
                    {!hasRefPrice ? (
                      <NoRefPrice />
                    ) : r.monthlyDbrBurnUsd > 0 ? (
                      <div className="flex flex-col items-start">
                        <span className="text-destructive">
                          -{formatDollar(r.monthlyDbrBurnUsd, 0)}
                        </span>
                        {/* the net figure already counts this — without the line
                            it would look like the cost column simply disagrees */}
                        {r.monthlyMerklUsd > 0 && (
                          <span className="text-xs text-success">
                            +{formatDollar(r.monthlyMerklUsd, 0)} rewards
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-destructive">—</span>
                    )}
                  </td>
                  <td
                    className={cn(
                      "py-2.5 pr-4 tabular-nums font-medium",
                      hasRefPrice && (r.monthlyNetUsdYield >= 0 ? "text-success" : "text-destructive"),
                    )}
                  >
                    {hasRefPrice ? formatDollar(r.monthlyNetUsdYield, 0) : <NoRefPrice />}
                  </td>
                  {/* <td
                    className={cn(
                      "py-2.5 pr-4 tabular-nums font-medium",
                      r.netApy != null && (r.netApy >= 0 ? "text-success" : "text-destructive"),
                    )}
                  >
                    {!hasRefPrice ? <NoRefPrice /> : r.netApy == null ? "—" : formatPercent(r.netApy)}
                  </td> */}
                  <td
                    className={cn(
                      "py-2.5 pr-4 tabular-nums",
                      // unlevered is the uninteresting case — keep it quiet
                      r.leverage != null && r.leverage > 1.005
                        ? "font-medium"
                        : "text-muted-foreground",
                    )}
                  >
                    {formatLeverage(r.leverage)}
                  </td>
                  <td className="py-2.5">
                    <div className="flex flex-col items-start">
                      <span
                        className={cn(
                          "tabular-nums font-medium",
                          r.equityNetApy != null &&
                            (r.equityNetApy >= 0 ? "text-success" : "text-destructive"),
                        )}
                      >
                        {!hasRefPrice ? (
                          <NoRefPrice />
                        ) : r.equityNetApy == null ? (
                          "—"
                        ) : (
                          formatPercent(r.equityNetApy)
                        )}
                      </span>
                      {/* points accrue on the whole position, so leverage multiplies
                          them the same way it multiplies the yield above */}
                      <PointsBadge market={r.market} leverage={r.leverage ?? 1} leverageDecimals={2} />
                    </div>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>
    </TooltipProvider>
  );
}

// ---------- main dialog ----------

export function YieldBreakdownDialog({
  open,
  onOpenChange,
  positions,
  dbrRefPrice,
  liveDbrPrice,
  onSaveDbrRefPrice,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  positions: PortfolioPosition[];
  dbrRefPrice: number | null;
  liveDbrPrice: number;
  onSaveDbrRefPrice: (v: number) => void;
}) {
  const [refPriceOpen, setRefPriceOpen] = useState(false);
  const rows = buildYieldRows(positions, dbrRefPrice);
  const totalMonthlyYield = rows.reduce((s, r) => s + r.monthlyUsdYield, 0);
  const totalMonthlyNetYield = rows.reduce((s, r) => s + r.monthlyNetUsdYield, 0);

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        {/* wide enough for the full breakdown; capped to the viewport on small screens.
            grid-cols-[minmax(0,1fr)] stops the table's min-content from stretching the
            dialog's single grid track — without it the header/description overflow and
            the table's own overflow-x-auto never engages. */}
        <DialogContent className="max-h-[85vh] w-[calc(100vw-2rem)] max-w-6xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <span className="flex size-7 items-center justify-center rounded-lg bg-success/10 text-success">
                <TrendingUp className="size-4" />
              </span>
              Yield breakdown
            </DialogTitle>
            <DialogDescription>
              Monthly yield estimated from your current deposits and APYs across all markets.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* totals summary */}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border/70 bg-muted/30 px-4 py-3">
              <div>
                <div className="text-xs text-muted-foreground">Total Monthly Yield</div>
                <div className="text-lg font-semibold tabular-nums text-success">
                  {formatDollar(totalMonthlyYield, 0)}
                </div>
              </div>

              {dbrRefPrice ? (
                <div>
                  <div className="text-xs text-muted-foreground">Total Monthly Net-Yield</div>
                  <div
                    className={cn(
                      "text-lg font-semibold tabular-nums",
                      totalMonthlyNetYield >= 0 ? "text-success" : "text-destructive",
                    )}
                  >
                    {formatDollar(totalMonthlyNetYield, 0)}
                  </div>
                </div>
              ) : null}

              <div className="ml-auto flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">
                  DBR ref:{" "}
                  {dbrRefPrice ? (
                    <span className="font-medium text-foreground">
                      {shortenNumber(dbrRefPrice, 4, true)}
                    </span>
                  ) : (
                    <span className="italic">not set</span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => setRefPriceOpen(true)}
                  className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <Pencil className="size-3" />
                  {dbrRefPrice ? "Update" : "Set"}
                </button>
              </div>
            </div>

            {/* info message */}
            {!dbrRefPrice && (
              <div className="rounded-lg bg-primary/5 border border-primary/20 px-3 py-2 text-sm text-muted-foreground">
                Set a <span className="font-semibold text-foreground">DBR reference price</span> to
                see your <span className="font-semibold text-foreground">net-yield</span>{" "}
                (yield minus borrowing costs). This is typically the price at which you bought
                your DBR.
              </div>
            )}

            {/* table */}
            {rows.length > 0 ? (
              <YieldTable rows={rows} dbrRefPrice={dbrRefPrice} />
            ) : (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No positions with yield found.
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <DbrRefPriceDialog
        open={refPriceOpen}
        onOpenChange={setRefPriceOpen}
        currentRefPrice={dbrRefPrice}
        liveDbrPrice={liveDbrPrice}
        onSave={onSaveDbrRefPrice}
      />
    </>
  );
}
