// Visual "skins" (design palettes) the team can switch between for review.
// Each skin overrides the CSS custom properties in globals.css via
// :root[data-skin="<id>"]. "emerald" is the default (no override block).
export type SkinId =
  | "emerald"
  | "tradfi"
  | "gold"
  | "neo"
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
};

export const SKINS: Skin[] = [
  { id: "emerald", label: "Emerald", description: "Simple, clean and green.", swatch: ["#13231c", "#34d399", "#10b981"] },
  { id: "tradfi", label: "Elegant TradFi", description: "Clean, light, institutional navy.", swatch: ["#f6f7f9", "#1e3a8a", "#15803d"] },
  { id: "gold", label: "Gold", description: "Deep navy with gold accents (sDOLA Earn).", swatch: ["#050810", "#FFC042", "#10D07A"] },
  { id: "neo", label: "Amethyst", description: "Indigo, violet & amber — bold.", swatch: ["#171e53", "#7448DC", "#FFC042"] },
  { id: "terminal", label: "Terminal", description: "Monospace, sharp, hacker-quant.", swatch: ["#080b0a", "#00e08a", "#f5d90a"] },
  { id: "aurora", label: "Aurora", description: "Glassy, soft, premium gradients.", swatch: ["#0a0e1d", "#8b8cf7", "#56e1c8"] },
  { id: "liquid-glass", label: "Liquid Glass", description: "Apple-style frosted glass.", swatch: ["#0a0e16", "#0a84ff", "#5e5ce6"] },
  { id: "cyber", label: "Cyber", description: "Geometrical shapes, steel and gold", swatch: ["#0c0e11", "#ffd60a", "#00e5ff"] },
];

export const DEFAULT_SKIN: SkinId = "emerald";
export const SKIN_STORAGE_KEY = "firm-skin";
export const SKIN_IDS = SKINS.map((s) => s.id);
