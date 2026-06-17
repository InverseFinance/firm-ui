"use client";

import { useEffect, useRef, useState } from "react";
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
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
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
    <div ref={ref} className="relative">
      <Button variant="ghost" size="icon" aria-label="Change design" onClick={() => setOpen((o) => !o)}>
        <Palette className="size-5" />
      </Button>
      {open && (
        <div className="absolute right-0 z-50 mt-2 w-72 overflow-hidden rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl">
          <div className="px-2.5 py-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Design
          </div>
          {SKINS.map((s) => (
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
        </div>
      )}
    </div>
  );
}
