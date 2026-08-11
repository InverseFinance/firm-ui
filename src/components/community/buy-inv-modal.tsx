"use client";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { BuyInvPanel, TokenLogo, INV_LOGO } from "@/components/community/buy-inv-panel";

/** Buy INV in a dialog. The /inv page renders the same panel inline instead. */
export function BuyInvModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TokenLogo src={INV_LOGO} alt="INV" size={28} />
            Buy INV
          </DialogTitle>
          <DialogDescription>
            Acquire INV with any token via Enso routing, it lands directly in your wallet.
          </DialogDescription>
        </DialogHeader>

        <BuyInvPanel active={open} />
      </DialogContent>
    </Dialog>
  );
}
