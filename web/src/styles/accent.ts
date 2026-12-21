/**
 * Accent colour: one chosen colour in, the derived tokens out. Pure, no DOM.
 * The five presets and their text colours come from the validated mockups and are kept as they are;
 * a free colour gets its tokens computed so that text stays readable (WCAG AA, 4.5:1).
 */

export const ACCENT_PRESETS = [
  { id: "lime", color: "#C6F135", ink: "#182100" },
  { id: "violet", color: "#8E7CFF", ink: "#0F0A2E" },
  { id: "orange", color: "#FF8B3D", ink: "#2A1000" },
  { id: "cyan", color: "#45D4E2", ink: "#00252A" },
  { id: "rose", color: "#FF6F9F", ink: "#33000F" },
] as const;

export const DEFAULT_ACCENT: string = ACCENT_PRESETS[0].color;

/** Smallest contrast accepted for text (WCAG AA, normal size). */
export const AA_TEXT = 4.5;

const WHITE = "#FFFFFF";
const BLACK = "#000000";

export type AccentTokens = {
  /** The chosen colour. */
  accent: string;
  /** Top of the raised gradient of accent keys. */
  hi: string;
  /** Text and icons placed on the accent. */
  ink: string;
};

type Rgb = [number, number, number];

/** `#RRGGBB` for `#rgb`, `rgb`, `#rrggbb` or `rrggbb`; `null` for anything else. */
export function parseHex(input: string): string | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(input.trim());
  if (!m?.[1]) return null;
  const hex = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
  return `#${hex.toUpperCase()}`;
}

function toRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex(rgb: Rgb): string {
  return `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** `a` mixed with `b`: 0 gives `a`, 1 gives `b` (per channel, as CSS `color-mix(in srgb)`). */
export function mix(a: string, b: string, t: number): string {
  const [x, y] = [toRgb(a), toRgb(b)];
  return toHex([0, 1, 2].map((i) => (x[i] ?? 0) + ((y[i] ?? 0) - (x[i] ?? 0)) * t) as Rgb);
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = toRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Tokens for a chosen accent colour (`#RRGGBB`, as returned by `parseHex`). */
export function accentTokens(color: string): AccentTokens {
  const accent = parseHex(color) ?? DEFAULT_ACCENT;
  const preset = ACCENT_PRESETS.find((p) => p.color === accent);
  // The key is a gradient from `hi` down to the accent: the text must hold on both ends.
  // A softer gradient is tried when no text colour holds on the mockup's one.
  for (const lift of [0.2, 0.1, 0]) {
    const hi = mix(accent, WHITE, lift);
    const worst = (ink: string) => Math.min(contrast(ink, accent), contrast(ink, hi));
    // Tinted text first (as the presets), plain black or white when the tint is not enough.
    const candidates = preset
      ? [preset.ink]
      : [mix(BLACK, accent, 0.1), mix(WHITE, accent, 0.06), BLACK, WHITE];
    const ink = candidates.find((c) => worst(c) >= AA_TEXT);
    if (ink) return { accent, hi, ink };
  }
  // Unreachable: on a single colour, black or white always reaches 4.58:1.
  const ink = luminance(accent) > 0.179 ? BLACK : WHITE;
  return { accent, hi: accent, ink };
}

/** Colours of the free-hue track, left to right. */
export const HUE_STOPS = [
  "#FF5B5B",
  "#FFB13D",
  "#D8F135",
  "#45E27F",
  "#45D4E2",
  "#6F8DFF",
  "#B97CFF",
  "#FF6F9F",
] as const;

/** The colour under the thumb of the hue track, for a position from 0 (left) to 1 (right). */
export function hueColor(position: number): string {
  const at = Math.min(1, Math.max(0, position)) * (HUE_STOPS.length - 1);
  const i = Math.min(HUE_STOPS.length - 2, Math.floor(at));
  return mix(HUE_STOPS[i] as string, HUE_STOPS[i + 1] as string, at - i);
}

/** The position on the hue track closest to a colour, 0 to 1 (to place the thumb on a saved colour). */
export function huePosition(color: string): number {
  const target = toRgb(parseHex(color) ?? DEFAULT_ACCENT);
  let best = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= 200; step++) {
    const c = toRgb(hueColor(step / 200));
    const distance = (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    if (distance < bestDistance) {
      best = step / 200;
      bestDistance = distance;
    }
  }
  return best;
}

/** CSS custom properties to set on the root element for these tokens. */
export function accentVars(t: AccentTokens): Record<string, string> {
  return {
    "--accent": t.accent,
    "--accent-hi": t.hi,
    "--accent-ink": t.ink,
  };
}
