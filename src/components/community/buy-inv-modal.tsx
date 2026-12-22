"use client";

import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BuyInvPanel, TokenLogo, INV_LOGO, type BuyInvDraft } from "@/components/community/buy-inv-panel";
import { useConnectModalAside } from "@/hooks/use-connect-modal-aside";

/** Buy INV in a dialog. The /inv page renders the same panel inline instead. */
export function BuyInvModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  // what's picked and typed, kept while the dialog steps aside for the wallet's connection; each opening
  // starts afresh
  const [draft, setDraft] = useState<BuyInvDraft>();
  const aside = useConnectModalAside(open);
  useEffect(() => {
    if (!open) setDraft(undefined);
  }, [open]);

  return (
    <Dialog open={aside.open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" onCloseAutoFocus={aside.onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TokenLogo src={INV_LOGO} alt="INV" size={28} />
            Buy INV
          </DialogTitle>
          <DialogDescription>
            Acquire INV with any token via Enso routing, it lands directly in your wallet.
          </DialogDescription>
        </DialogHeader>

        <BuyInvPanel active={open} initial={draft} onDraftChange={setDraft} />
      </DialogContent>
    </Dialog>
  );
}
