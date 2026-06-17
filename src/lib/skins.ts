// Visual "skins" (design palettes) the team can switch between for review.
// Each skin overrides the CSS custom properties in globals.css via
// :root[data-skin="<id>"]. "emerald" is the default (no override block).
export type SkinId =
  | "emerald"
  | "tradfi"
  | "gold"
  | "emerald-plus"
  | "amethyst"
  | "neo"
  | "anime"
  | "terminal"
  | "aurora";

export type Skin = {
  id: SkinId;
  label: string;
  description: string;
  /** [background, primary, accent] preview swatch */
  swatch: [string, string, string];
};

export const SKINS: Skin[] = [
  { id: "emerald", label: "Emerald", description: "The signature FiRM look.", swatch: ["#13231c", "#34d399", "#10b981"] },
  { id: "tradfi", label: "Elegant TradFi", description: "Clean, light, institutional navy.", swatch: ["#f6f7f9", "#1e3a8a", "#15803d"] },
  { id: "gold", label: "Gold", description: "Deep navy with gold accents (sDOLA Earn).", swatch: ["#050810", "#FFC042", "#10D07A"] },
  { id: "emerald-plus", label: "Emerald+", description: "Emerald, but bolder.", swatch: ["#06140d", "#1fe39a", "#5cf3c0"] },
  { id: "amethyst", label: "Amethyst", description: "Violet over deep indigo.", swatch: ["#0d1130", "#7448DC", "#34d399"] },
  { id: "neo", label: "Neo", description: "Indigo, violet & amber — bold.", swatch: ["#171e53", "#7448DC", "#FFC042"] },
  { id: "anime", label: "Anime", description: "Playful, with a mascot.", swatch: ["#1a1228", "#f472b6", "#34d399"] },
  { id: "terminal", label: "Terminal", description: "Monospace, sharp, hacker-quant.", swatch: ["#080b0a", "#00e08a", "#f5d90a"] },
  { id: "aurora", label: "Aurora", description: "Glassy, soft, premium gradients.", swatch: ["#0a0e1d", "#8b8cf7", "#56e1c8"] },
];

export const DEFAULT_SKIN: SkinId = "emerald";
export const SKIN_STORAGE_KEY = "firm-skin";
export const SKIN_IDS = SKINS.map((s) => s.id);
