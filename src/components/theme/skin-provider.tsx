"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { DEFAULT_SKIN, SKIN_IDS, SKIN_STORAGE_KEY, type SkinId } from "@/lib/skins";

type SkinCtx = { skin: SkinId; setSkin: (s: SkinId) => void };
const Ctx = createContext<SkinCtx>({ skin: DEFAULT_SKIN, setSkin: () => {} });

// Skin display fonts — applied directly on <body> (the `font-sans` utility is
// inlined by Tailwind's @theme, so overriding --font-sans in CSS doesn't work).
const SKIN_FONT: Partial<Record<SkinId, string>> = {
  terminal: "var(--font-jetbrains), ui-monospace, SFMono-Regular, monospace",
  aurora: "var(--font-sora), ui-sans-serif, system-ui, sans-serif",
};

export function SkinProvider({ children }: { children: ReactNode }) {
  const [skin, setSkinState] = useState<SkinId>(DEFAULT_SKIN);

  const applyFont = (s: SkinId) => {
    document.body.style.fontFamily = SKIN_FONT[s] ?? "";
  };

  const setSkin = (s: SkinId) => {
    setSkinState(s);
    document.documentElement.dataset.skin = s;
    applyFont(s);
    try {
      localStorage.setItem(SKIN_STORAGE_KEY, s);
    } catch {
      /* ignore */
    }
  };

  // hydrate from whatever the no-flash inline script already applied
  useEffect(() => {
    const cur = document.documentElement.dataset.skin as SkinId | undefined;
    if (cur && SKIN_IDS.includes(cur)) {
      setSkinState(cur);
      applyFont(cur);
    } else {
      // unknown/retired skin left in localStorage — fall back and overwrite it
      setSkin(DEFAULT_SKIN);
    }
  }, []);

  return <Ctx.Provider value={{ skin, setSkin }}>{children}</Ctx.Provider>;
}

export const useSkin = () => useContext(Ctx);
