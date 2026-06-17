"use client";

import { useEffect, useState } from "react";
import { useAccount } from "wagmi";
import { readContract, signMessage } from "@wagmi/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { isAddress, type Address } from "viem";
import { CheckCircle2, Loader2, PlusCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { wagmiConfig } from "@/lib/wagmi";
import { ERC20_ABI } from "@/config/abis";
import { apiPost } from "@/lib/api";
import { cn } from "@/lib/utils";

const MAX_DESC = 500;
const FORUM_URL = "https://forum.inverse.finance/c/collateral-requests/11";
const DISCORD_URL = "https://discord.gg/YpYJC7R5nv";

export const REQ_COL_SIGN_MSG = "I would like to suggest a new collateral on FiRM: "

type PostResult = { status: "success" } | { status: "error"; message?: string };

export function RequestCollateralModal({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill values applied each time the modal opens (e.g. a "+1" on a group). */
  initial?: { collateral?: string; description?: string };
}) {
  const { address, isConnected } = useAccount();
  const queryClient = useQueryClient();

  const [collateral, setCollateral] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // seed (or clear) the form whenever the modal opens
  useEffect(() => {
    if (!open) return;
    setCollateral(initial?.collateral ?? "");
    setDescription(initial?.description ?? "");
    setError(null);
    setSuccess(false);
    // initial is read once per open; intentionally not a dependency
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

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

  function reset() {
    setCollateral("");
    setDescription("");
    setError(null);
    setSuccess(false);
  }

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
            setError("Couldn't read that token contract — check the address.");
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
        setSuccess(true);
        queryClient.invalidateQueries({ queryKey: ["firm", "collateral-requests"] });
      } else {
        setError(result.message || "Request failed. Please try again.");
      }
    } catch {
      setError("Network error — please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setTimeout(reset, 200);
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <PlusCircle className="size-4" />
            </span>
            Request a new collateral
          </DialogTitle>
          <DialogDescription>
            Suggest a token to add as collateral on FiRM. Paste its address (the symbol is read on-chain) or type
            a symbol.
          </DialogDescription>
        </DialogHeader>

        {success ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <CheckCircle2 className="size-12 text-success" />
            <div>
              <p className="font-semibold">Request submitted!</p>
              <p className="text-sm text-muted-foreground">Thanks, it&apos;ll show up in the list shortly.</p>
            </div>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Close
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Collateral *</label>
              <Input
                placeholder="Token address (0x…) or symbol"
                value={collateral}
                onChange={(e) => setCollateral(e.target.value)}
              />
              {trimmed.length > 0 && !collateralValid && (
                <p className="text-xs text-destructive">
                  {trimmed.startsWith("0x")
                    ? "That doesn't look like a valid address."
                    : "Symbols must be letters/numbers only — or paste the token address."}
                </p>
              )}
              {isAddr && meta.isFetching && (
                <p className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Loader2 className="size-3 animate-spin" /> Reading token on-chain…
                </p>
              )}
              {isAddr && meta.isError && (
                <p className="text-xs text-destructive">Couldn&apos;t read this token contract — check the address.</p>
              )}
              {isAddr && meta.data && (
                <p className="text-xs text-muted-foreground">
                  Detected <span className="font-semibold text-foreground">{meta.data.symbol}</span>
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label className="text-sm font-medium">Why is it a good collateral for FiRM?</label>
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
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
              <Button className={cn("w-full")} size="lg" disabled={!canSubmit} onClick={submit}>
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
        )}
      </DialogContent>
    </Dialog>
  );
}
