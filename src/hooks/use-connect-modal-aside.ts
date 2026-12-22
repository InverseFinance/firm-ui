"use client";

import { useConnectModal } from "@rainbow-me/rainbowkit";

/**
 * For a dialog with a "connect wallet" button in it: the dialog steps aside while RainbowKit's connect
 * modal is open, and comes back once it's gone (connected or not). A Radix modal dialog makes the rest of
 * the page unclickable (the body's pointer-events) and keeps the focus in, so RainbowKit's modal, portalled
 * to the body too, couldn't be used over it. While aside, the dialog's content is unmounted: whatever it
 * needs to show again (e.g. what was typed) is kept above it.
 */
export function useConnectModalAside(open: boolean) {
  const { connectModalOpen } = useConnectModal();
  return {
    open: open && !connectModalOpen,
    // stepping aside, the focus stays with the connect modal, not back to what opened the dialog
    onCloseAutoFocus: (event: Event) => {
      if (connectModalOpen) event.preventDefault();
    },
  };
}
