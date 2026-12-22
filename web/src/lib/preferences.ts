/**
 * Theme and accent follow the account: applied when it signs in, saved when they change. The
 * language stays in the browser. The appearance store applies a change at once; saving waits for
 * the last one (a colour slider moves a lot).
 */
import type { Preferences } from "#shared/auth.ts";
import { ACCENT_PRESETS } from "@/styles/accent.ts";
import { appearanceStore, pendingTheme, setPendingTheme } from "@/styles/appearance.ts";
import { api } from "./api.ts";

export type SavedPreferences = Pick<Preferences, "theme" | "accent">;

/** The account keeps a preset's name or `#rrggbb`; the store knows only colours. */
export const accentColor = (accent: string) =>
  ACCENT_PRESETS.find((preset) => preset.id === accent)?.color ?? accent;
export const accentName = (color: string) =>
  ACCENT_PRESETS.find((preset) => preset.color.toLowerCase() === color.toLowerCase())?.id ??
  color.toLowerCase();

const WAIT = 400;
let saved: SavedPreferences | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let stop: (() => void) | undefined;
let failed: (error: unknown) => void = () => {};
/** Told when a change could not be saved to the account (it still holds in this browser). */
export function onPreferencesError(handler: (error: unknown) => void): void {
  failed = handler;
}

function changes(): Partial<SavedPreferences> {
  const { theme, accent } = appearanceStore().get();
  return {
    ...(theme !== saved?.theme ? { theme } : {}),
    ...(accentName(accent) !== saved?.accent.toLowerCase()
      ? { accent: accentName(accent) as Preferences["accent"] }
      : {}),
  };
}

async function save(keepalive = false): Promise<void> {
  clearTimeout(timer);
  timer = undefined;
  const patch = changes();
  if (!saved || Object.keys(patch).length === 0) return;
  const before = saved;
  saved = { ...saved, ...patch };
  try {
    await api.patch("/auth/preferences", patch, { keepalive });
  } catch (error) {
    if (saved) saved = before;
    failed(error);
  }
}

const leaving = () => {
  if (timer !== undefined) void save(true);
};

/**
 * Applies the account's preferences, then saves every later change to it. A theme chosen on the
 * sign-in screen just before is kept, and saved to the account.
 */
export function applyPreferences(preferences: SavedPreferences): void {
  const chosen = pendingTheme();
  stopSavingPreferences();
  saved = { theme: preferences.theme, accent: preferences.accent };
  appearanceStore().set({
    theme: chosen ?? preferences.theme,
    accent: accentColor(preferences.accent),
  });
  const unsubscribe = appearanceStore().subscribe(() => {
    clearTimeout(timer);
    timer = setTimeout(save, WAIT);
  });
  window.addEventListener("pagehide", leaving);
  stop = () => {
    unsubscribe();
    window.removeEventListener("pagehide", leaving);
  };
  if (chosen) void save();
}

export function stopSavingPreferences(): void {
  // The theme that waited is taken; one chosen while an account was signed in is not the next one's.
  setPendingTheme(undefined);
  stop?.();
  stop = undefined;
  clearTimeout(timer);
  timer = undefined;
  saved = null;
}
