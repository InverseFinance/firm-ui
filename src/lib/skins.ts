// Visual "skins" (design palettes) the team can switch between for review.
// Each skin overrides the CSS custom properties in globals.css via
// :root[data-skin="<id>"]. "emerald" is the default (no override block).
export type SkinId =
  | "emerald"
  | "gold"
  | "golden-terminal"
  | "terminal"
  | "aurora"
  | "liquid-glass"
  | "cyber";

export type Skin = {
  id: SkinId;
  label: string;
  description: string;
  /** [background, primary, accent] preview swatch */
  swatch: [string, string, string];
  /** kept working (CSS + stored value) but left out of the picker */
  hidden?: boolean;
};

export const SKINS: Skin[] = [
  { id: "emerald", label: "Emerald", description: "Simple, clean and green.", swatch: ["#13231c", "#34d399", "#10b981"] },
  { id: "gold", label: "Gold", description: "Deep navy with gold accents (sDOLA Earn).", swatch: ["#050810", "#FFC042", "#10D07A"] },
  { id: "golden-terminal", label: "Golden Terminal", description: "Gold palette on a gridded trading desk.", swatch: ["#050810", "#FFC042", "#10D07A"], hidden: true },
  { id: "terminal", label: "Terminal", description: "Monospace, sharp, hacker-quant.", swatch: ["#080b0a", "#00e08a", "#f5d90a"] },
  { id: "aurora", label: "Aurora", description: "Glassy, soft, premium gradients.", swatch: ["#0a0e1d", "#8b8cf7", "#56e1c8"] },
  { id: "liquid-glass", label: "Liquid Glass", description: "Apple-style frosted glass.", swatch: ["#0a0e16", "#0a84ff", "#5e5ce6"] },
  { id: "cyber", label: "Cyber", description: "Geometrical shapes, steel and gold", swatch: ["#0c0e11", "#ffd60a", "#00e5ff"] },
];

export const DEFAULT_SKIN: SkinId = "emerald";
export const SKIN_STORAGE_KEY = "firm-skin";
export const SKIN_IDS = SKINS.map((s) => s.id);
