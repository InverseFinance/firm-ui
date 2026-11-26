"use client";

import { useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { formatUnits, type Hash } from "viem";
import { useAccount } from "wagmi";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Circle, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useFirmAction } from "@/hooks/use-firm-actions";
import { useCanBatch } from "@/hooks/use-multisig";
import {
  closeClaimFlow,
  fetchClaimHelperState,
  getClaimFlow,
  getServerClaimFlow,
  subscribeClaimFlow,
  txAllowClaimHelper,
  txClaimAndCompound,
  txClaimAndStake,
  type ClaimFlow,
} from "@/lib/claim-helper";
import { fetchClaimedAmount } from "@/lib/rewards";
import { MONOLITH_DASHBOARD_URL } from "@/lib/monolith";
import { recipientLabel } from "@/components/markets/monolith-stake-modal";
import { shortenNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/**
 * A first claim through FiRM's claim helper: the escrow's one-time authorization, then
 * the claim that stakes or deposits the rewards, each with its progress, and how it
 * ended. One transaction for both where the wallet batches (a Safe's included). Mounted
 * once in the root layout; `startClaimFlow` opens it.
 */
export function ClaimFlowModal() {
  const { flow, open } = useSyncExternalStore(subscribeClaimFlow, getClaimFlow, getServerClaimFlow);
  return (
    <Dialog
      open={open && !!flow}
      onOpenChange={(next) => {
        if (!next) closeClaimFlow();
      }}
    >
      {flow && <ClaimSteps key={flow.id} flow={flow} />}
    </Dialog>
  );
}

// a gutter on phones, and scrolls rather than spilling off a short window
const CONTENT_CLASS = "max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-md overflow-y-auto";

type StepState = "idle" | "wallet" | "pending" | "safe" | "done" | "error";
type StepStatus = { state: StepState; message?: string };

const STATUS_TEXT: Record<Exclude<StepState, "error">, string> = {
  idle: "Waiting",
  wallet: "Confirm in your wallet",
  pending: "Confirming…",
  safe: "Waiting for your Safe's owners",
  done: "Done",
};

function StepRow({ n, title, detail, status }: { n: number; title: string; detail: string; status: StepStatus }) {
  const busy = status.state === "wallet" || status.state === "pending" || status.state === "safe";
  return (
    <li
      className={cn(
        "flex items-start gap-3 rounded-lg border px-3 py-2.5",
        status.state === "done" ? "border-success/30 bg-success/5" : busy ? "border-primary/40 bg-primary/5" : "border-border",
      )}
    >
      <span className="mt-0.5 shrink-0">
        {status.state === "done" ? (
          <CheckCircle2 className="size-5 text-success" />
        ) : status.state === "error" ? (
          <AlertTriangle className="size-5 text-destructive" />
        ) : busy ? (
          <Loader2 className="size-5 animate-spin text-primary" />
        ) : (
          <Circle className="size-5 text-muted-foreground/50" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">
          {n}. {title}
        </span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
        <span
          className={cn(
            "mt-1 block text-xs font-medium",
            status.state === "error" ? "text-destructive" : status.state === "done" ? "text-success" : busy ? "text-primary" : "text-muted-foreground",
          )}
        >
          {status.state === "error" ? `Failed: ${status.message ?? "unknown error"}` : STATUS_TEXT[status.state]}
        </span>
      </span>
    </li>
  );
}

function ClaimSteps({ flow }: { flow: ClaimFlow }) {
  const { address: account } = useAccount();
  const canBatch = useCanBatch();
  const queryClient = useQueryClient();
  // the card's rewards and the escrow's authorization have just changed
  const { run, isPending } = useFirmAction(() => {
    void queryClient.invalidateQueries({ queryKey: ["firm", "rewards"] });
    void queryClient.invalidateQueries({ queryKey: ["firm", "claim-helper"] });
  });
  const [steps, setSteps] = useState<StepStatus[]>([{ state: "idle" }, { state: "idle" }]);
  const [finished, setFinished] = useState(false);
  // the stake's exact amount, once done
  const [staked, setStaked] = useState<bigint | null>(null);

  const { reward, destination, stake, vault, recipient } = flow;
  // where the staked tokens or vault shares land
  const landing = recipient ? `sent to ${recipientLabel(recipient)}` : "in your wallet";
  const amount = (raw: bigint) => `${shortenNumber(Number(formatUnits(raw, reward.decimals)), 2)} ${reward.symbol}`;
  const together = canBatch === true;
  const verb = destination === "stake" ? "stake" : "deposit";
  const claimLabel = destination === "stake" ? `Claim & stake ${reward.symbol}` : `Claim & deposit ${reward.symbol} in Yearn`;

  const setStep = (indices: number[], status: StepStatus) =>
    setSteps((prev) => prev.map((s, i) => (indices.includes(i) ? status : s)));
  const progress = (indices: number[]) => ({
    onSubmitted: () => setStep(indices, { state: "pending" }),
    onSafeProposal: () => setStep(indices, { state: "safe" }),
    onError: (reason: string) => setStep(indices, { state: "error", message: reason }),
  });
  const claim = () =>
    destination === "stake" && stake
      ? txClaimAndStake(flow.market, flow.escrow, stake, recipient)
      : txClaimAndCompound(flow.market, flow.escrow, vault!, recipient);

  const start = async () => {
    let hash: Hash | undefined;
    if (together) {
      // the claim adds the authorization while the escrow lacks it: one transaction
      setStep([0, 1], { state: "wallet" });
      hash = await run(claimLabel, claim, progress([0, 1]));
      if (!hash) return;
      setStep([0, 1], { state: "done" });
    } else {
      // a retry after the authorization went through goes straight to the claim
      if (steps[0].state !== "done") {
        const { allowed } = await fetchClaimHelperState(flow.escrow, 0n);
        if (!allowed) {
          setStep([0], { state: "wallet" });
          const allowHash = await run("Authorize the claim helper", () => txAllowClaimHelper(flow.escrow), progress([0]));
          if (!allowHash) return;
        }
        setStep([0], { state: "done" });
      }
      setStep([1], { state: "wallet" });
      hash = await run(claimLabel, claim, progress([1]));
      if (!hash) return;
      setStep([1], { state: "done" });
    }
    if (destination === "stake" && stake && account) {
      // what the stake minted, exactly: the claim has grown a little since the card's read
      const minted = await fetchClaimedAmount(hash, stake.staker, recipient?.address ?? account).catch(() => 0n);
      setStaked(minted > 0n ? minted : reward.raw);
    }
    setFinished(true);
  };

  if (finished) {
    return (
      <DialogContent className={CONTENT_CLASS}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-success/10 text-success">
              <CheckCircle2 className="size-4" />
            </span>
            {destination === "stake" ? `${amount(staked ?? reward.raw)} staked` : `${reward.symbol} deposited in Yearn`}
            {recipient && ` for ${recipientLabel(recipient)}`}
          </DialogTitle>
          <DialogDescription>
            {destination === "stake" && stake
              ? recipient
                ? `The ${stake.stakedSymbol} went to ${recipientLabel(recipient)}. It earns ${stake.coinSymbol} from the market's next revenue distribution on, and only that address can claim it, delegate its votes or unstake it on Monolith.`
                : `Your ${stake.stakedSymbol} earns ${stake.coinSymbol} from the market's next revenue distribution on. Claim it, delegate your votes or unstake on Monolith.`
              : `${recipient ? `The ${vault?.symbol} shares went to ${recipientLabel(recipient)}. They` : `Your ${vault?.symbol} shares`} grow as Yearn compounds the revenue into ${reward.symbol}. Next time, a claim goes straight to the vault in one transaction.`}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <DialogClose asChild>
            <Button className="w-full">Done</Button>
          </DialogClose>
          {/* it shows the connected wallet's positions: another address's stake shows once that one connects */}
          {destination === "stake" && (
            <Button asChild variant="outline" className="w-full">
              <a href={MONOLITH_DASHBOARD_URL} target="_blank" rel="noopener noreferrer">
                {recipient ? "Open the Monolith dashboard" : "Open your Monolith dashboard"} <ArrowUpRight />
              </a>
            </Button>
          )}
        </div>
      </DialogContent>
    );
  }

  const failed = steps.some((s) => s.state === "error");
  return (
    <DialogContent className={CONTENT_CLASS}>
      <DialogHeader>
        <DialogTitle>
          {destination === "stake" ? `Claim & stake your ${reward.symbol}` : `Claim & deposit your ${reward.symbol}`}
        </DialogTitle>
        <DialogDescription>
          The first time, your escrow has to let FiRM&apos;s claim helper claim its rewards for you.{" "}
          {together ? "Both steps go in one transaction." : "Your wallet asks for each step in turn."}
        </DialogDescription>
      </DialogHeader>
      <ol className="space-y-2">
        <StepRow
          n={1}
          title="Authorize FiRM's claim helper"
          detail="One time only: lets it claim your escrow's rewards, to stake or deposit them for you"
          status={steps[0]}
        />
        <StepRow
          n={2}
          title={destination === "stake" ? `Claim & stake ${amount(reward.raw)}` : `Claim & deposit ${amount(reward.raw)}`}
          detail={
            destination === "stake" && stake
              ? `For ${stake.stakedSymbol} on Monolith, ${landing}`
              : `For ${vault?.symbol} shares in Yearn's ${reward.symbol} vault, ${landing}`
          }
          status={steps[1]}
        />
      </ol>
      <Button className="w-full" size="lg" disabled={isPending} onClick={start}>
        {isPending ? (
          <>
            <Loader2 className="animate-spin" /> In progress…
          </>
        ) : failed ? (
          "Try again"
        ) : together ? (
          `Authorize & ${verb} in one transaction`
        ) : (
          `Authorize, then ${verb}`
        )}
      </Button>
    </DialogContent>
  );
}
