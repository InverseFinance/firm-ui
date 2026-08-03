"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Palette, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSkin } from "@/components/theme/skin-provider";
import { SKINS } from "@/lib/skins";
import { cn } from "@/lib/utils";

function Swatch({ colors }: { colors: [string, string, string] }) {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg ring-1 ring-border" style={{ background: colors[0] }}>
      <span className="flex gap-0.5">
        <span className="size-2 rounded-full" style={{ background: colors[1] }} />
        <span className="size-2 rounded-full" style={{ background: colors[2] }} />
      </span>
    </span>
  );
}

export function SkinSwitcher() {
  const { skin, setSkin } = useSkin();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (!open && btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      // fixed-position the panel just under the button; header is sticky so this stays valid.
      // clamp so the panel never runs off either edge (on mobile the button isn't near the
      // right edge, so anchoring to it would push the panel off-screen to the left).
      const panelW = Math.min(288, window.innerWidth - 16); // w-72, capped to viewport
      const maxRight = window.innerWidth - panelW - 8; // keep the left edge ≥ 8px on-screen
      const right = Math.min(Math.max(8, window.innerWidth - r.right), maxRight);
      setPos({ top: r.bottom + 8, right });
    }
    setOpen((o) => !o);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <Button ref={btnRef} variant="ghost" size="icon" aria-label="Change design" onClick={toggle}>
        <Palette className="size-5" />
      </Button>
      {open &&
        pos &&
        createPortal(
          // portaled to <body> so it escapes the header's backdrop-filter context
          // (otherwise its own backdrop blur can't sample the page beneath it)
          <div
            ref={panelRef}
            style={{ position: "fixed", top: pos.top, right: pos.right }}
            className="z-50 w-72 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
          >
            <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Design
            </div>
            {/* hidden skins stay listed while active so the panel never looks empty-checked */}
            {SKINS.filter((s) => !s.hidden || s.id === skin).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSkin(s.id);
                  setOpen(false);
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent",
                  skin === s.id && "bg-accent/60",
                )}
              >
                <Swatch colors={s.swatch} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    {s.label}
                    {skin === s.id && <Check className="size-3.5 text-primary" />}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">{s.description}</span>
                </span>
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
