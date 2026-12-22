"use client";

// jrDOLA (Junior Tranche) stake / unstake UI, rendered on the /jrdola page.
// `active` exists so a consumer that hides the panel (e.g. behind a dialog) can
// pause the wallet reads and the ticking timeline clock.
import { useEffect, useMemo, useState } from "react";
import { useAccount } from "wagmi";
import { useQuery } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { formatUnits, parseUnits, type Address } from "viem";
import { Loader2, ShieldAlert, ArrowUpRight, ChevronDown } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useJdolaStaking, useJrDolaPosition, useJuniorWithdrawState } from "@/hooks/use-jdola";
import { useDolaStaking } from "@/hooks/use-dola-staking";
import { useDolaPrice, useDbrPrice } from "@/hooks/use-markets";
import { useDolaBalance, useDolaBalanceRaw, useTokenBalance, useTokenBalanceRaw } from "@/hooks/use-token-balance";
import {
  txStakeJrDola,
  txQueueWithdrawal,
  txCompleteWithdraw,
  txCancelWithdrawal,
  txRenewWithdrawal,
  estimateWithdrawDelay,
  MAX_WITHDRAW_DELAY,
} from "@/lib/firm-jrdola";
import { ADDRESSES } from "@/config/addresses";
import { cn } from "@/lib/utils";
import { formatDollar, formatPercent, shortAddress, shortenNumber } from "@/lib/format";

const SDOLA = ADDRESSES.sDola as Address;
export const JRDOLA_DOCS =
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

/** Stats + stake/unstake tabs. Consumers supply their own surface (dialog or card). */
export function JrDolaStakePanel({
  active = true,
  onStaked,
}: {
  /** false while a containing modal is closed: pauses wallet reads and the clock */
  active?: boolean;
  /** fired after a successful stake — the modal uses it to close itself */
  onStaked?: () => void;
}) {
  const { address, isConnected } = useAccount();
  const [tab, setTab] = useState<"stake" | "unstake">("stake");

  // `live` reads the two vaults' totalAssets/totalSupply on-chain so the APYs and
  // TVL track deposits as they land, falling back to the API snapshot
  const stats = useJdolaStaking({ live: active });
  // the senior pool, for the sDOLA leg of the post-deposit estimate
  const sDolaStats = useDolaStaking({ live: active });
  const dolaPrice = useDolaPrice();
  const dbrPriceUsd = useDbrPrice()?.priceUsd ?? 0;
  const { balanceRaw, balance: jrBalance, supplyRaw, refetch: refetchPosition } =
    useJrDolaPosition(active);
  const wd = useJuniorWithdrawState(active);

  const sDolaExRate = stats.sDolaExRate || 1;
  const jrDolaExRate = stats.jrDolaExRate || 0;

  // staked value: jrDOLA → sDOLA → DOLA
  const sDolaStaked = jrDolaExRate * jrBalance;
  const dolaStaked = sDolaStaked * sDolaExRate;
  // what the position earns per month at the current total APY, in DOLA
  const monthlyDolaYield = (dolaStaked * stats.totalApy) / 100 / 12;

  // after a confirmed tx: pull the pool stats *and* the user's on-chain state,
  // otherwise the staked balance sits stale until the 30s poll comes round
  const refreshAfterTx = () => {
    stats.refetch();
    refetchPosition();
    wd.refetch();
  };

  return (
    <div className="space-y-4">
      {/* APY / TVL */}
      <div className="flex gap-2">
        <Stat label="APY" value={formatPercent(stats.totalApy)} loading={stats.isLoading} />
        <Stat label="Projected APY" value={formatPercent(stats.totalProjectedApy)} loading={stats.isLoading} />
        <Stat label="TVL" value={formatDollar(stats.tvlUsd, 2, true)} loading={stats.isLoading} />
      </div>

      {/* the connected user's position, shown on both tabs */}
      {jrBalance > 0 && (
        <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
          <Row
            label="Your staked jrDOLA"
            value={`${shortenNumber(jrBalance, 4)} (${shortenNumber(dolaStaked, 2)} DOLA)`}
          />
          <Row
            label="Current yield"
            value={<span className="text-emerald-500">≈ {shortenNumber(monthlyDolaYield, 2)} DOLA/month</span>}
          />
        </div>
      )}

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
          jrOnlyApy={stats.apy}
          sDolaApy={stats.sDolaApy}
          tvlUsd={stats.tvlUsd}
          sDolaTvlUsd={sDolaStats.tvlUsd}
          dolaPrice={dolaPrice}
          onDone={refreshAfterTx}
          onStaked={onStaked}
        />
      ) : (
        <UnstakeTab
          address={address as Address}
          supplyRaw={supplyRaw}
          balanceRaw={balanceRaw}
          dolaStaked={dolaStaked}
          sDolaExRate={sDolaExRate}
          jrDolaExRate={jrDolaExRate}
          exitWindow={stats.exitWindow}
          withdrawFeePerc={stats.withdrawFeePerc}
          wd={wd}
          active={active}
          onDone={refreshAfterTx}
        />
      )}

      <a
        href={JRDOLA_DOCS}
        target="_blank"
        rel="noreferrer"
        className="block text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
      >
        Learn more about jrDOLA and its risks
      </a>

      <TechnicalDetails stats={stats} dbrPriceUsd={dbrPriceUsd} />
    </div>
  );
}

// ---------- technical details ----------

const ETHERSCAN = "https://etherscan.io/address/";

const JUNIOR_CONTRACTS: { label: string; address: string }[] = [
  { label: "jrDOLA vault", address: ADDRESSES.jdola },
  { label: "DOLA deposit helper", address: ADDRESSES.jdolaHelper },
  { label: "Withdrawal escrow", address: ADDRESSES.juniorEscrow },
  { label: "Withdraw-delay model", address: ADDRESSES.juniorWithdrawModel },
  { label: "sDOLA (underlying)", address: ADDRESSES.sDola },
  { label: "DBR (reward token)", address: ADDRESSES.DBR },
];

function AddressRow({ label, address }: { label: string; address: string }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-muted-foreground">{label}</span>
      <a
        href={`${ETHERSCAN}${address}`}
        target="_blank"
        rel="noreferrer"
        title={address}
        className="font-mono text-primary hover:underline"
      >
        {shortAddress(address)}
      </a>
    </div>
  );
}

/** Collapsed by default: contract addresses and the raw revenue figures the APYs come from. */
function TechnicalDetails({
  stats,
  dbrPriceUsd,
}: {
  stats: ReturnType<typeof useJdolaStaking>;
  dbrPriceUsd: number;
}) {
  const [open, setOpen] = useState(false);
  const budgetUsd = stats.yearlyRewardBudget * dbrPriceUsd;

  return (
    <div className="border-t border-border/60 pt-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} />
        {open ? "Hide" : "Show"} technical details
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
            <Row
              label="Yearly reward budget"
              value={
                <>
                  {shortenNumber(stats.yearlyRewardBudget, 2)} DBR
                  {dbrPriceUsd > 0 && (
                    <span className="ml-1.5 text-muted-foreground">
                      ({formatDollar(budgetUsd, 2, true)})
                    </span>
                  )}
                </>
              }
            />
            <Row
              label="Revenue this epoch"
              value={`${shortenNumber(stats.weeklyRevenueInDola, 2)} DOLA`}
            />
            <Row
              label="Revenue past epoch"
              value={`${shortenNumber(stats.pastWeekRevenueInDola, 2)} DOLA`}
            />
          </div>

          <div className="space-y-1 rounded-lg bg-muted/40 px-3 py-2">
            {JUNIOR_CONTRACTS.map((c) => (
              <AddressRow key={c.address} label={c.label} address={c.address} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
function StakeTab({
  sDolaExRate,
  jrDolaExRate,
  jrOnlyApy,
  sDolaApy,
  tvlUsd,
  sDolaTvlUsd,
  dolaPrice,
  onDone,
  onStaked,
}: {
  sDolaExRate: number;
  jrDolaExRate: number;
  /** jrDOLA's own (DBR revenue) APY */
  jrOnlyApy: number;
  /** the underlying sDOLA yield */
  sDolaApy: number;
  /** jrDOLA TVL, USD */
  tvlUsd: number;
  /** sDOLA (senior pool) TVL, USD */
  sDolaTvlUsd: number;
  /** DOLA price, to value the deposit against the USD TVLs */
  dolaPrice: number;
  onDone: () => void;
  onStaked?: () => void;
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

  // Both legs earn from revenue pots that don't grow with deposits, so new money
  // spreads them thinner. Sizes are compared in USD, matching the TVL figures.
  const addedDola = fromDola ? amountNum : amountNum * sDolaExRate;
  const addedUsd = addedDola * dolaPrice;
  const jrLeg = tvlUsd > 0 ? jrOnlyApy * (tvlUsd / (tvlUsd + addedUsd)) : jrOnlyApy;
  // Staking DOLA routes through sDOLA first, minting new sDOLA and diluting the
  // senior pool too. Staking sDOLA you already hold doesn't — those shares exist.
  const sDolaLeg =
    fromDola && sDolaTvlUsd > 0 ? sDolaApy * (sDolaTvlUsd / (sDolaTvlUsd + addedUsd)) : sDolaApy;
  const postDepositApy = amountNum > 0 && tvlUsd > 0 ? jrLeg + sDolaLeg : null;

  const { run, isPending } = useFirmAction(() => {
    setAmount("");
    onDone();
    onStaked?.();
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
        {postDepositApy != null && (
          <Row
            label="APY after deposit (est.)"
            value={
              <>
                <span className="text-muted-foreground">{formatPercent(jrOnlyApy + sDolaApy)} → </span>
                <span className="text-emerald-500">{formatPercent(postDepositApy)}</span>
              </>
            }
          />
        )}
      </div>

      <Button
        className="w-full"
        size="lg"
        disabled={!canStake || isPending}
        onClick={() =>
          run(`Stake ${from} into jrDOLA`, () => txStakeJrDola(amount, fromDola, sDolaExRate, jrDolaExRate), {
            needPoaFirst: true,
          })
        }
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
        You can stake from DOLA or sDOLA, but unstaking always returns sDOLA.
      </p>
      <p className="text-xs font-bold text-foreground">
        Important note: staking is instant but unstaking has a withdrawal queue.
      </p>
    </div>
  );
}

function UnstakeTab({
  address,
  supplyRaw,
  balanceRaw,
  dolaStaked,
  sDolaExRate,
  jrDolaExRate,
  exitWindow,
  withdrawFeePerc,
  wd,
  active,
  onDone,
}: {
  address: Address;
  supplyRaw: bigint;
  balanceRaw: bigint;
  dolaStaked: number;
  sDolaExRate: number;
  jrDolaExRate: number;
  exitWindow: number;
  withdrawFeePerc: number;
  wd: ReturnType<typeof useJuniorWithdrawState>;
  active: boolean;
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
    queryKey: [
      "firm",
      "jdola-delay",
      supplyRaw.toString(),
      jrSharesRaw.toString(),
      wd.escrowSharesRaw.toString(),
      address,
    ],
    // a supply of 0 (still loading) reads as "withdrawing everything" and the
    // model returns its maximum delay — wait for the real number
    enabled: active && !!address && jrSharesRaw > 0n && supplyRaw > 0n,
    // the delay is priced on the whole exit queue, so it is what the escrow will
    // hold once these shares join what is already queued
    queryFn: () => estimateWithdrawDelay(supplyRaw, wd.escrowSharesRaw + jrSharesRaw, address),
    staleTime: 30_000,
  });
  const delay = delaySecs ?? 0;

  // Renewing re-runs the delay on the amount *already* queued at the current
  // supply. It has to be that amount, not zero: the escrow checks the recomputed
  // delay against the cap we send, and a cap even one second short reverts.
  const { data: renewDelaySecs, isFetching: renewDelayLoading } = useQuery({
    queryKey: [
      "firm",
      "jdola-renew-delay",
      supplyRaw.toString(),
      wd.escrowSharesRaw.toString(),
      address,
    ],
    enabled: active && !!address && wd.hasExpiredWithdrawal && supplyRaw > 0n,
    // renewing queues nothing new: these shares are already in the escrow, so the
    // escrow's balance is the total on its own — adding pendingRaw would count
    // this account twice
    queryFn: () => estimateWithdrawDelay(supplyRaw, wd.escrowSharesRaw, address),
    staleTime: 30_000,
  });
  const renewDelay = renewDelaySecs ?? 0;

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

  // ticking clock so the timelines stay live while the panel is on screen
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active]);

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

  // what the schedule becomes if the expired withdrawal is renewed now
  const renewMarkers: TimelineMarker[] | null =
    wd.hasExpiredWithdrawal && renewDelay > 0 && exitWindow > 0
      ? (() => {
          const queueEnd = nowMs + renewDelay * 1000;
          return [
            { time: nowMs, label: "Now", isNow: true },
            { time: queueEnd, label: "Queue ends · exit window opens" },
            { time: queueEnd + exitWindow * 1000, label: "Exit window ends" },
          ];
        })()
      : null;

  return (
    <div className="space-y-4">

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

        {wd.hasPending && (
          <p className="rounded-lg bg-primary/10 px-3 py-2 text-xs text-primary">
            You already have a pending withdrawal, queuing again merges both, using the longer queue duration.
          </p>
        )}

        <Button
          className="w-full"
          disabled={!canQueue}
          // asked first, as inverse-web asks for its withdrawal's first step (not to renew, complete or cancel it)
          onClick={() =>
            run("Queue jrDOLA withdrawal", () => txQueueWithdrawal(jrSharesRaw, delay || MAX_WITHDRAW_DELAY), {
              needPoaFirst: true,
            })
          }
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

      {/* 2) Complete / renew / cancel — an expired window still has shares in the
          escrow, so this section stays up until they're withdrawn or cancelled. */}
      {wd.hasPending && (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <div className="text-sm font-semibold">
            {wd.hasExpiredWithdrawal ? "2. Renew your expired withdrawal" : "2. Complete your withdrawal"}
          </div>
          <div className="rounded-lg bg-muted/40 px-3 py-2 text-sm">
            <Row
              label="Pending withdrawal"
              value={`${shortenNumber(pendingSDola, 2)} sDOLA (${shortenNumber(pendingDola, 2)} DOLA)`}
            />
            {wd.hasExpiredWithdrawal ? (
              <>
                <Row label="Exit window closed" value={fmtDateTime(wd.exitWindowEnd)} />
                <Row
                  label="New queue duration"
                  value={renewDelayLoading ? "…" : renewDelay > 0 ? fmtDuration(renewDelay) : "—"}
                />
              </>
            ) : wd.isWithinExitWindow ? (
              <Row label="Complete before" value={fmtDateTime(wd.exitWindowEnd)} />
            ) : (
              <Row label="Exit window starts" value={fmtDateTime(wd.exitWindowStart)} />
            )}
          </div>

          {(pendingMarkers ?? renewMarkers) && (
            <div className="rounded-xl border border-border/60 bg-background/40 p-3">
              {renewMarkers && (
                <div className="mb-1 text-xs font-medium text-muted-foreground">After renewing</div>
              )}
              <WithdrawTimeline markers={(pendingMarkers ?? renewMarkers)!} now={nowMs} />
            </div>
          )}

          {wd.hasExpiredWithdrawal ? (
            <>
              <p className="flex items-start gap-2 rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                <ShieldAlert className="mt-0.5 size-4 shrink-0" />
                The exit window closed before this was completed, so it can&apos;t be completed as it
                stands. Renewing restarts the queue for the same amount, nothing extra is withdrawn,
                and your jrDOLA keeps earning in the escrow until you complete it.
              </p>
              <Button
                className="w-full"
                disabled={isPending || renewDelayLoading}
                onClick={() =>
                  run("Renew jrDOLA withdrawal", () => txRenewWithdrawal(renewDelay || MAX_WITHDRAW_DELAY))
                }
              >
                {isPending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" /> Renewing…
                  </>
                ) : (
                  "Renew expired withdrawal"
                )}
              </Button>
            </>
          ) : wd.isWithinExitWindow ? (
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
