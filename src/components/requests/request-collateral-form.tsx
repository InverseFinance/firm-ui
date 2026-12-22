"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useAccount } from "wagmi";
import { readContract, signMessage } from "@wagmi/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { isAddress, type Address } from "viem";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { wagmiConfig } from "@/lib/wagmi";
import { ERC20_ABI } from "@/config/abis";
import { apiPost } from "@/lib/api";

const MAX_DESC = 500;
const FORUM_URL = "https://forum.inverse.finance/c/collateral-requests/11";
const DISCORD_URL = "https://discord.gg/YpYJC7R5nv";

export const REQ_COL_SIGN_MSG = "I would like to suggest a new collateral on FiRM: "

type PostResult = { status: "success" } | { status: "error"; message?: string };

export type CollateralDraft = { collateral?: string; description?: string };

/**
 * A request for a new FiRM collateral, signed by the connected wallet and sent to the Inverse API
 * (/f2/request-collateral): the Community page's "Suggest collateral" dialog, and the Feedback tab's
 * Collateral topic. Each time it's mounted it starts afresh, from `initial` if given.
 */
export function RequestCollateralForm({
  initial,
  focusOnMount,
  onDraftChange,
  onSubmitted,
  onClose,
}: {
  /** Pre-fill values (e.g. a "+1" on a group, or a draft kept by the host), read when the form mounts. */
  initial?: CollateralDraft;
  /** Puts the cursor in the collateral field once the form shows. */
  focusOnMount?: boolean;
  /** Told of each edit: for a host that keeps the draft while the form is unmounted. */
  onDraftChange?: (draft: CollateralDraft) => void;
  /** Called once the request is accepted; without it, the form shows its own confirmation. */
  onSubmitted?: () => void;
  /** The confirmation's Close button. */
  onClose?: () => void;
}) {
  const { address, isConnected } = useAccount();
  const queryClient = useQueryClient();
  const collateralId = useId();
  const descriptionId = useId();
  const collateralRef = useRef<HTMLInputElement>(null);

  const [collateral, setCollateral] = useState(initial?.collateral ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (focusOnMount) collateralRef.current?.focus();
  }, [focusOnMount]);

  const trimmed = collateral.trim();
  const isAddr = isAddress(trimmed);
  // a plain symbol must be alphanumeric (matches the API's /[^0-9a-z]/i rule)
  const symbolValid = !isAddr && /^[0-9a-z]+$/i.test(trimmed);
  const collateralValid = isAddr || symbolValid;
  const descValid = description.length <= MAX_DESC && !/[<>/\\{}]/.test(description);

  // live on-chain symbol + decimals when a valid address is entered
  const meta = useQuery({
    queryKey: ["token-meta", isAddr ? trimmed.toLowerCase() : null],
    enabled: isAddr,
    staleTime: 5 * 60_000,
    retry: 1,
    queryFn: async () => {
      const [s, d] = await Promise.all([
        readContract(wagmiConfig, { address: trimmed as Address, abi: ERC20_ABI, functionName: "symbol" }),
        readContract(wagmiConfig, { address: trimmed as Address, abi: ERC20_ABI, functionName: "decimals" }),
      ]);
      return { symbol: s as string, decimals: Number(d) };
    },
  });

  const canSubmit =
    isConnected && collateralValid && descValid && !submitting && !(isAddr && (meta.isFetching || meta.isError));

  async function submit() {
    if (!address) return;
    setSubmitting(true);
    setError(null);
    try {
      let value = "";
      let symbol = "";
      let decimals: number | "" = "";

      if (isAddr) {
        value = trimmed;
        // reuse the symbol + decimals already read on-chain for the preview
        let resolved = meta.data;
        if (!resolved) {
          try {
            const [s, d] = await Promise.all([
              readContract(wagmiConfig, { address: trimmed as Address, abi: ERC20_ABI, functionName: "symbol" }),
              readContract(wagmiConfig, { address: trimmed as Address, abi: ERC20_ABI, functionName: "decimals" }),
            ]);
            resolved = { symbol: s as string, decimals: Number(d) };
          } catch {
            setError("Couldn't read that token contract, check the address.");
            setSubmitting(false);
            return;
          }
        }
        symbol = resolved.symbol;
        decimals = resolved.decimals;
      } else {
        symbol = trimmed;
      }

      // sign a message to prove account ownership
      let sig: string;
      try {
        sig = await signMessage(wagmiConfig, {
          message: `${REQ_COL_SIGN_MSG}${symbol}\nSubmitted by ${address.toLowerCase()}`,
        });
      } catch {
        setError("Signature request rejected.");
        setSubmitting(false);
        return;
      }

      const result = await apiPost<PostResult>("/f2/request-collateral", {
        value,
        symbol,
        description,
        account: address,
        wouldUse: false,
        decimals,
        sig,
      });

      if (result.status === "success") {
        queryClient.invalidateQueries({ queryKey: ["firm", "collateral-requests"] });
        if (onSubmitted) onSubmitted();
        else setSuccess(true);
      } else {
        setError(result.message || "Request failed. Please try again.");
      }
    } catch {
      setError("Network error: please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  if (success) {
    return (
      <div className="flex flex-col items-center gap-3 py-6 text-center">
        <CheckCircle2 className="size-12 text-success" />
        <div>
          <p className="font-semibold">Request submitted!</p>
          <p className="text-sm text-muted-foreground">Thanks, it&apos;ll show up in the list shortly.</p>
        </div>
        <Button variant="outline" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor={collateralId} className="text-sm font-medium">
          Collateral *
        </label>
        <Input
          ref={collateralRef}
          id={collateralId}
          placeholder="Token address (0x…) or symbol"
          value={collateral}
          onChange={(e) => {
            setCollateral(e.target.value);
            onDraftChange?.({ collateral: e.target.value, description });
          }}
        />
        {trimmed.length > 0 && !collateralValid && (
          <p className="text-xs text-destructive">
            {trimmed.startsWith("0x")
              ? "That doesn't look like a valid address."
              : "Symbols must be letters/numbers only, or paste the token address."}
          </p>
        )}
        {isAddr && meta.isFetching && (
          <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3 animate-spin" /> Reading token on-chain…
          </p>
        )}
        {isAddr && meta.isError && (
          <p className="text-xs text-destructive">Couldn&apos;t read this token contract, check the address.</p>
        )}
        {isAddr && meta.data && (
          <p className="text-xs text-muted-foreground">
            Detected <span className="font-semibold text-foreground">{meta.data.symbol}</span>
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <label htmlFor={descriptionId} className="text-sm font-medium">
          Why is it a good collateral for FiRM?
        </label>
        <textarea
          id={descriptionId}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            onDraftChange?.({ collateral, description: e.target.value });
          }}
          maxLength={MAX_DESC}
          rows={4}
          placeholder="Give a short description (liquidity, demand, risk profile…)"
          className="flex w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
        />
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>{!descValid && description.length <= MAX_DESC ? "Avoid < > / \\ { } characters." : ""}</span>
          <span className="tabular-nums">
            {description.length} / {MAX_DESC}
          </span>
        </div>
      </div>

      <p className="text-xs text-muted-foreground">
        Max 3 requests per day. For more detail, post on the{" "}
        <a href={FORUM_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
          forum
        </a>{" "}
        or{" "}
        <a href={DISCORD_URL} target="_blank" rel="noreferrer" className="text-primary hover:underline">
          Discord
        </a>
        .
      </p>

      {error && (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {!isConnected ? (
        <ConnectButton.Custom>
          {({ openConnectModal }) => (
            <Button className="w-full" size="lg" onClick={openConnectModal}>
              Connect wallet to submit
            </Button>
          )}
        </ConnectButton.Custom>
      ) : (
        <Button className="w-full" size="lg" disabled={!canSubmit} onClick={submit}>
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" /> Submitting…
            </>
          ) : (
            "Submit the request"
          )}
        </Button>
      )}
    </div>
  );
}
