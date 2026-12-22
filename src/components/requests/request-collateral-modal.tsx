"use client";

import { useEffect, useState } from "react";
import { PlusCircle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { RequestCollateralForm, type CollateralDraft } from "@/components/requests/request-collateral-form";
import { useConnectModalAside } from "@/hooks/use-connect-modal-aside";

export function RequestCollateralModal({
  open,
  onOpenChange,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Pre-fill values applied each time the modal opens (e.g. a "+1" on a group). */
  initial?: CollateralDraft;
}) {
  // what's typed, kept while the dialog steps aside for the wallet's connection; each opening starts from
  // initial
  const [draft, setDraft] = useState<CollateralDraft>();
  const aside = useConnectModalAside(open);

  useEffect(() => {
    if (!open) setDraft(undefined);
  }, [open]);

  return (
    <Dialog open={aside.open} onOpenChange={onOpenChange}>
      <DialogContent onCloseAutoFocus={aside.onCloseAutoFocus}>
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
        {/* mounted with the dialog's content: a fresh form each time it shows, from the draft or initial */}
        <RequestCollateralForm
          initial={draft ?? initial}
          onDraftChange={setDraft}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
