"use client";

import { useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { formatUnits, parseUnits, type Address } from "viem";
import { Loader2, ShieldAlert, ArrowUpRight } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useJdolaStaking, useJrDolaPosition, useJuniorWithdrawState } from "@/hooks/use-jdola";
import { useDolaBalance, useDolaBalanceRaw, useTokenBalance, useTokenBalanceRaw } from "@/hooks/use-token-balance";
import {
  txStakeJrDola,
  txQueueWithdrawal,
  txCompleteWithdraw,
  txCancelWithdrawal,
  estimateWithdrawDelay,
  MAX_WITHDRAW_DELAY,
} from "@/lib/firm-jrdola";
import { ADDRESSES } from "@/config/addresses";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortenNumber } from "@/lib/format";

const SDOLA = ADDRESSES.sDola as Address;
const JRDOLA_LOGO = "https://www.inverse.finance/assets/sDOLAx128.png";
const JRDOLA_DOCS =
  "https://docs.inverse.finance/inverse-finance/inverse-finance/products/tokens/dola/jrdola";
// instant alternative to queued withdrawal: swap jrDOLA → DOLA
const SWAP_URL =
  "https://swap.defillama.com/?chain=ethereum&from=0x6f80a22a57C7F0257094eA8D426AF3F747defbC7&tab=swap&to=0x865377367054516e17014ccded1e7d814edc9ce4";

function fmtDuration(secs: number): string {
  if (!secs || secs <= 0 || isNaN(secs)) return "—";
  const d = Math.floor(secs / 86400);
  const h = Math.floor((secs % 86400) / 3600);
  const m = Math.floor((secs % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${Math.max(1, m)}m`;
}
const fmtDateTime = (ms: number) =>
  new Date(ms).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

function fmtRelative(ms: number, now: number): string {
  const diff = ms - now;
  if (Math.abs(diff) < 60_000) return diff >= 0 ? "very soon" : "just now";
  const dur = fmtDuration(Math.floor(Math.abs(diff) / 1000));
  return diff >= 0 ? `in ${dur}` : `${dur} ago`;
}

type TimelineMarker = { time: number; label: string; isNow?: boolean };

/** Vertical withdrawal timeline (queue → exit window), proportional to real durations. */
function WithdrawTimeline({ markers, now }: { markers: TimelineMarker[]; now: number }) {
  const valid = markers.filter((m) => !!m.time && !isNaN(m.time)).sort((a, b) => a.time - b.time);
  if (valid.length < 2) return null;
  const min = valid[0].time;
  const span = valid[valid.length - 1].time - min || 1;
  const pad = 12;
  const avail = 108;
  const gap = 36; // min px between markers so labels never overlap
  const tops: number[] = [];
  let prev = -Infinity;
  for (const m of valid) {
    let t = pad + ((m.time - min) / span) * avail;
    if (t < prev + gap) t = prev + gap;
    tops.push(t);
    prev = t;
  }
  const height = tops[tops.length - 1] + pad;

  return (
    <div className="relative pl-1" style={{ height }}>
      <div
        className="absolute w-px bg-border"
        style={{ left: 5, top: tops[0], height: tops[tops.length - 1] - tops[0] }}
      />
      {valid.map((m, i) => (
        <div
          key={`${m.label}-${i}`}
          className="absolute left-0 flex items-center gap-2.5"
          style={{ top: tops[i], transform: "translateY(-50%)" }}
        >
          <span
            className={cn(
              "relative z-10 block size-2.5 shrink-0 rounded-full",
              m.isNow ? "bg-primary ring-2 ring-primary/25" : "bg-muted-foreground/70",
            )}
          />
          <div className="leading-tight">
            <div className={cn("text-xs font-medium", m.isNow ? "text-primary" : "text-foreground")}>{m.label}</div>
            <div className="text-[11px] tabular-nums text-muted-foreground">
              {fmtDateTime(m.time)}{ !m.isNow && ' · '+fmtRelative(m.time, now)}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function Stat({ label, value, loading }: { label: string; value: string; loading?: boolean }) {
  return (
    <div className="flex-1 rounded-xl border border-border/70 bg-muted/30 p-3 text-center">
      <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular-nums text-emerald-500">
        {loading ? "…" : value}
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

/** Reusable jrDOLA stake / unstake modal (Junior Tranche). */
export function JrDolaModal({ open, onOpenChange }: { open: boolean; onOpenChange: (v: boolean) => void }) {
  const { address, isConnected } = useAccount();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"stake" | "unstake">("stake");

  const stats = useJdolaStaking();
  const { balanceRaw, balance: jrBalance, supplyRaw } = useJrDolaPosition(open);
  const wd = useJuniorWithdrawState(open);

  const sDolaExRate = stats.sDolaExRate || 1;
  const jrDolaExRate = stats.jrDolaExRate || 0;

  // staked value: jrDOLA → sDOLA → DOLA
  const sDolaStaked = jrDolaExRate * jrBalance;
  const dolaStaked = sDolaStaked * sDolaExRate;
  console.log('jrBalance', jrBalance)
  console.log('jrDolaExRate', jrDolaExRate)
  console.log('sDolaStaked', sDolaStaked)
  console.log('sDolaExRate', sDolaExRate)
  console.log('dolaStaked', dolaStaked)
  console.log('===')

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["firm", "jdola-staking"] });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88dvh] max-w-md overflow-y-auto overscroll-contain">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={JRDOLA_LOGO} alt="jrDOLA" width={26} height={26} className="rounded-full ring-1 ring-border/60" />
            jrDOLA — Junior Tranche
          </DialogTitle>
          <DialogDescription>
            Stake DOLA or sDOLA into jrDOLA to earn a boosted yield. Staking is instant; unstaking is a
            queued withdrawal that returns sDOLA.
          </DialogDescription>
        </DialogHeader>

        {/* APY / TVL */}
        <div className="flex gap-2">
          <Stat label="APY" value={formatPercent(stats.totalApy)} loading={stats.isLoading} />
          <Stat label="Projected APY" value={formatPercent(stats.totalProjectedApy)} loading={stats.isLoading} />
          <Stat label="TVL" value={formatDollar(stats.tvlUsd, 2, true)} loading={stats.isLoading} />
        </div>

        {/* tabs */}
        <div className="grid grid-cols-2 rounded-full border border-border/60 bg-muted/40 p-0.5 text-sm">
          {(["stake", "unstake"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={cn(
                "rounded-full py-1.5 font-medium capitalize transition-colors",
                tab === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>

        {!isConnected ? (
          <ConnectButton.Custom>
            {({ openConnectModal }) => (
              <Button className="w-full" size="lg" onClick={openConnectModal}>
                Connect wallet
              </Button>
            )}
          </ConnectButton.Custom>
        ) : tab === "stake" ? (
          <StakeTab
            sDolaExRate={sDolaExRate}
            jrDolaExRate={jrDolaExRate}
            onDone={invalidate}
            onOpenChange={onOpenChange}
          />
        ) : (
          <UnstakeTab
            address={address as Address}
            supplyRaw={supplyRaw}
            balanceRaw={balanceRaw}
            jrBalance={jrBalance}
            dolaStaked={dolaStaked}
            sDolaExRate={sDolaExRate}
            jrDolaExRate={jrDolaExRate}
            exitWindow={stats.exitWindow}
            withdrawFeePerc={stats.withdrawFeePerc}
            wd={wd}
            open={open}
            onDone={invalidate}
          />
        )}

        <a
          href={JRDOLA_DOCS}
          target="_blank"
          rel="noreferrer"
          className="text-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Learn more about jrDOLA and its risks
        </a>
      </DialogContent>
    </Dialog>
  );
}

function StakeTab({
  sDolaExRate,
  jrDolaExRate,
  onDone,
  onOpenChange,
}: {
  sDolaExRate: number;
  jrDolaExRate: number;
  onDone: () => void;
  onOpenChange: (v: boolean) => void;
}) {
  const [from, setFrom] = useState<"DOLA" | "sDOLA">("DOLA");
  const [amount, setAmount] = useState("");
  const fromDola = from === "DOLA";

  const dolaBal = useDolaBalance();
  const dolaRaw = useDolaBalanceRaw();
  const sdolaBal = useTokenBalance(SDOLA, 18);
  const sdolaRaw = useTokenBalanceRaw(SDOLA);
  const balance = fromDola ? dolaBal : sdolaBal;

  const amountNum = parseFloat(amount) || 0;
  // estimated jrDOLA received (DOLA → sDOLA → jrDOLA, or sDOLA → jrDOLA)
  const jrOut = jrDolaExRate > 0 ? (fromDola ? amountNum / sDolaExRate : amountNum) / jrDolaExRate : 0;
  const insufficient = amountNum > balance + 1e-9;
  const canStake = amountNum > 0 && !insufficient;

  const { run, isPending } = useFirmAction(() => {
    setAmount("");
    onDone();
    onOpenChange(false);
  });

  const setMax = () => setAmount(formatUnits(fromDola ? dolaRaw : sdolaRaw, 18));

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Deposit from</span>
        <div className="inline-flex rounded-full border border-border/60 bg-muted/40 p-0.5 text-xs">
          {(["DOLA", "sDOLA"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setFrom(t)}
              className={cn(
                "rounded-full px-3 py-1 font-medium transition-colors",
                from === t ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/40 p-3">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>You stake</span>
          <button onClick={setMax} className="hover:text-foreground">
            Balance: {shortenNumber(balance, 4)} {from}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <Input
            inputMode="decimal"
            placeholder="0.0"
            value={amount}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "" || /^\d*\.?\d*$/.test(v)) setAmount(v);
            }}
            className="h-11 border-0 bg-transparent px-0 text-2xl font-semibold tabular-nums shadow-none focus-visible:ring-0"
          />
          <span className="shrink-0 rounded-full bg-secondary px-3 py-1.5 text-sm font-semibold">{from}</span>
        </div>
      </div>

      <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
        <Row label="You receive (est.)" value={`≈ ${shortenNumber(jrOut, 4)} jrDOLA`} />
      </div>

      <Button
        className="w-full"
        size="lg"
        disabled={!canStake || isPending}
        onClick={() => run(`Stake ${from} into jrDOLA`, () => txStakeJrDola(amount, fromDola, sDolaExRate, jrDolaExRate))}
      >
        {isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" /> Staking…
          </>
        ) : insufficient ? (
          `Insufficient ${from}`
        ) : amountNum <= 0 ? (
          "Enter an amount"
        ) : (
          "Stake jrDOLA"
        )}
      </Button>
      <p className="text-xs text-muted-foreground">
        You can stake from DOLA or sDOLA, but unstaking always returns sDOLA. Staking is instant; unstaking is not.
      </p>
    </div>
  );
}

function UnstakeTab({
  address,
  supplyRaw,
  balanceRaw,
  jrBalance,
  dolaStaked,
  sDolaExRate,
  jrDolaExRate,
  exitWindow,
  withdrawFeePerc,
  wd,
  open,
  onDone,
}: {
  address: Address;
  supplyRaw: bigint;
  balanceRaw: bigint;
  jrBalance: number;
  dolaStaked: number;
  sDolaExRate: number;
  jrDolaExRate: number;
  exitWindow: number;
  withdrawFeePerc: number;
  wd: ReturnType<typeof useJuniorWithdrawState>;
  open: boolean;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(""); // in DOLA terms
  const [isMax, setIsMax] = useState(false);

  const amountNum = parseFloat(amount) || 0;
  // DOLA → jrDOLA shares
  const jrShares = jrDolaExRate > 0 && sDolaExRate > 0 ? amountNum / sDolaExRate / jrDolaExRate : 0;
  const jrSharesRaw = useMemo(() => {
    if (isMax) return balanceRaw;
    const raw = parseUnits(jrShares > 0 ? jrShares.toFixed(18) : "0", 18);
    return raw > balanceRaw ? balanceRaw : raw;
  }, [isMax, jrShares, balanceRaw]);

  // estimated dynamic withdrawal delay for this amount
  const { data: delaySecs, isFetching: delayLoading } = useQuery({
    queryKey: ["firm", "jdola-delay", supplyRaw.toString(), jrSharesRaw.toString(), address],
    enabled: open && !!address && jrSharesRaw > 0n,
    queryFn: () => estimateWithdrawDelay(supplyRaw, jrSharesRaw, address),
    staleTime: 30_000,
  });
  const delay = delaySecs ?? 0;

  const { run, isPending } = useFirmAction(() => {
    setAmount("");
    setIsMax(false);
    wd.refetch();
    onDone();
  });

  const setMax = () => {
    setAmount(dolaStaked > 0 ? dolaStaked.toFixed(6) : "");
    setIsMax(true);
  };

  const pendingSDola = jrDolaExRate * wd.pending;
  const pendingDola = pendingSDola * sDolaExRate;
  const canQueue = jrSharesRaw > 0n && !isPending;

  // ticking clock so the timelines stay live while the modal is open
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [open]);

  // preview timeline for the withdrawal being queued: now → queue ends (exit opens) → exit ends
  const queueMarkers: TimelineMarker[] | null =
    jrSharesRaw > 0n && delay > 0 && exitWindow > 0
      ? (() => {
          const queueEnd = nowMs + delay * 1000;
          return [
            { time: nowMs, label: "Now", isNow: true },
            { time: queueEnd, label: "Queue ends · exit window opens" },
            { time: queueEnd + exitWindow * 1000, label: "Exit window ends" },
          ];
        })()
      : null;

  // timeline for an already-queued withdrawal
  const pendingMarkers: TimelineMarker[] | null =
    wd.hasComingExit && wd.exitWindowStart && wd.exitWindowEnd
      ? [
          { time: wd.exitWindowStart, label: "Exit window opens" },
          { time: wd.exitWindowEnd, label: "Exit window ends" },
          { time: nowMs, label: "Now", isNow: true },
        ]
      : null;

  return (
    <div className="space-y-4">
      <div className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
        <Row
          label="Your staked jrDOLA"
          value={
            jrBalance > 0 ? `${shortenNumber(jrBalance, 4)} (${shortenNumber(dolaStaked, 2)} DOLA)` : "—"
          }
        />
      </div>

      {/* 1) Queue a withdrawal */}
      <div className="space-y-2">
        <div className="text-sm font-semibold">1. Queue a withdrawal (in DOLA terms)</div>
        <div className="space-y-1.5 rounded-xl border border-border/60 bg-background/40 p-3">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Amount to withdraw</span>
            <button onClick={setMax} className="hover:text-foreground">
              Max: {shortenNumber(dolaStaked, 2)} DOLA
            </button>
          </div>
          <div className="flex items-center gap-2">
            <Input
              inputMode="decimal"
              placeholder="0.0"
              value={amount}
              onChange={(e) => {
                const v = e.target.value;
                if (v === "" || /^\d*\.?\d*$/.test(v)) {
                  setAmount(v);
                  setIsMax(false);
                }
              }}
              className="h-10 border-0 bg-transparent px-0 text-xl font-semibold tabular-nums shadow-none focus-visible:ring-0"
            />
            <span className="shrink-0 rounded-full bg-secondary px-3 py-1 text-sm font-semibold">DOLA</span>
          </div>
        </div>

        <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
          <Row
            label="Queue duration"
            value={delayLoading ? "…" : jrSharesRaw > 0n ? fmtDuration(delay) : "—"}
          />
          <Row label="Exit window" value={exitWindow ? `${fmtDuration(exitWindow)}` : "—"} />
          <Row label="Withdraw fee" value={withdrawFeePerc ? formatPercent(withdrawFeePerc) : "0%"} />
        </div>

        {queueMarkers && (
          <div className="rounded-xl border border-border/60 bg-background/40 p-3">
            <div className="mb-1 text-xs font-medium text-muted-foreground">Withdrawal timeline</div>
            <WithdrawTimeline markers={queueMarkers} now={nowMs} />
          </div>
        )}

        {wd.hasComingExit && (
          <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary">
            You already have a pending withdrawal — queuing again merges both, using the longer queue duration.
          </p>
        )}

        <Button
          className="w-full"
          disabled={!canQueue}
          onClick={() => run("Queue jrDOLA withdrawal", () => txQueueWithdrawal(jrSharesRaw, delay || MAX_WITHDRAW_DELAY))}
        >
          {isPending ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Queuing…
            </>
          ) : jrSharesRaw <= 0n ? (
            "Enter an amount"
          ) : isMax ? (
            "Initiate full withdrawal"
          ) : (
            "Initiate withdrawal"
          )}
        </Button>
      </div>

      {/* 2) Complete / cancel */}
      {wd.hasComingExit && (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <div className="text-sm font-semibold">2. Complete your withdrawal</div>
          <div className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
            <Row
              label="Pending withdrawal"
              value={`${shortenNumber(pendingSDola, 2)} sDOLA (${shortenNumber(pendingDola, 2)} DOLA)`}
            />
            {wd.isWithinExitWindow ? (
              <Row label="Complete before" value={fmtDateTime(wd.exitWindowEnd)} />
            ) : (
              <Row label="Exit window starts" value={fmtDateTime(wd.exitWindowStart)} />
            )}
          </div>

          {pendingMarkers && (
            <div className="rounded-xl border border-border/60 bg-background/40 p-3">
              <WithdrawTimeline markers={pendingMarkers} now={nowMs} />
            </div>
          )}

          {wd.isWithinExitWindow ? (
            <Button
              className="w-full"
              disabled={isPending}
              onClick={() => run("Complete jrDOLA withdrawal", () => txCompleteWithdraw())}
            >
              {isPending ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Completing…
                </>
              ) : (
                "Complete withdrawal"
              )}
            </Button>
          ) : (
            <p className="rounded-lg bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              Your withdrawal is in its queue phase. You&apos;ll be able to complete it once the exit window opens.
            </p>
          )}

          {wd.hasExpiredWithdrawal && (
            <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              The exit window expired — queue the withdrawal again to reset it.
            </p>
          )}

          <Button
            variant="outline"
            className="w-full"
            disabled={!wd.canCancel || isPending}
            onClick={() => run("Cancel jrDOLA withdrawal", () => txCancelWithdrawal())}
          >
            Cancel withdrawal
          </Button>
          {!wd.canCancel && (
            <p className="text-center text-xs text-muted-foreground">
              Cancelling is only possible once the exit window has started.
            </p>
          )}
        </div>
      )}

      <a
        href={SWAP_URL}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-center justify-center gap-1 text-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
      >
        Need it instantly? Swap jrDOLA at market price <ArrowUpRight className="size-3.5" />
      </a>
    </div>
  );
}
