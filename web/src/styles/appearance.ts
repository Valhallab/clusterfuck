/**
 * Theme (light, dark or as the system), accent colour and language, applied at once and kept in
 * the browser.
 *
 * - `useAppearance()` reads and changes them from a component.
 * - `appearanceStore()` is the same state outside React: call `set()` when the account's saved
 *   preferences arrive and `subscribe()` to save a change back to the account.
 * - `web/public/boot.js` replays the saved values before the first paint.
 */
import { useSyncExternalStore } from "react";
import { LANGUAGES, type Language, pickLanguage } from "@/i18n/languages.ts";
import { accentTokens, accentVars, DEFAULT_ACCENT, parseHex } from "./accent.ts";

export const THEME_CHOICES = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type ResolvedTheme = "light" | "dark";

export type LanguageChoice = "system" | Language;

export type Appearance = {
  /** What the person chose. */
  theme: ThemeChoice;
  /** Accent colour, `#RRGGBB`. */
  accent: string;
  /** Interface language, or "system" to follow the browser. */
  language: LanguageChoice;
};
export type AppearanceState = Appearance & {
  /** The theme on screen: `theme`, or the system's when `theme` is "system". */
  resolvedTheme: ResolvedTheme;
  /** The language on screen: `language`, or the browser's first supported one. */
  resolvedLanguage: Language;
};

/** Browser storage key, shared with `web/public/boot.js`. */
export const STORAGE_KEY = "cf.appearance";
/** Page background per theme (`--desk`), for the browser's own chrome on phones. */
export const THEME_COLOR: Record<ResolvedTheme, string> = { light: "#E3E4E8", dark: "#111215" };

const DEFAULTS: Appearance = { theme: "system", accent: DEFAULT_ACCENT, language: "system" };

/** What the store needs from the page; tests give their own. */
export type AppearanceEnv = {
  root: {
    lang: string;
    dataset: Record<string, string | undefined>;
    style: { setProperty(name: string, value: string): void };
  };
  storage: Pick<Storage, "getItem" | "setItem"> | null;
  systemDark: Pick<MediaQueryList, "matches" | "addEventListener"> | null;
  /** The browser's preferred languages (`navigator.languages`). */
  systemLanguages: readonly string[];
  themeColor: { setAttribute(name: string, value: string): void } | null;
};

export type AppearanceStore = {
  get(): AppearanceState;
  /** Changes the theme, the accent, the language or several; invalid values are ignored. Applies and saves at once. */
  set(patch: Partial<Appearance>): void;
  /** Calls `listener` after each change; returns the function that stops it. */
  subscribe(listener: () => void): () => void;
};

function isTheme(value: unknown): value is ThemeChoice {
  return THEME_CHOICES.includes(value as ThemeChoice);
}

function isLanguage(value: unknown): value is LanguageChoice {
  return value === "system" || LANGUAGES.includes(value as Language);
}

/** Keeps the valid fields of `input`, and `fallback` for the rest. */
function validated(input: Partial<Record<keyof Appearance, unknown>>, fallback: Appearance) {
  const { theme, accent, language } = input;
  return {
    theme: isTheme(theme) ? theme : fallback.theme,
    accent: (typeof accent === "string" && parseHex(accent)) || fallback.accent,
    language: isLanguage(language) ? language : fallback.language,
  };
}

function readSaved(storage: AppearanceEnv["storage"]): Appearance {
  try {
    return validated(JSON.parse(storage?.getItem(STORAGE_KEY) ?? "null") ?? {}, DEFAULTS);
  } catch {
    return DEFAULTS;
  }
}

export function createAppearance(env: AppearanceEnv): AppearanceStore {
  const listeners = new Set<() => void>();
  let choice = readSaved(env.storage);
  let state = resolve();

  function resolve(): AppearanceState {
    const system: ResolvedTheme = env.systemDark?.matches ? "dark" : "light";
    return {
      ...choice,
      resolvedTheme: choice.theme === "system" ? system : choice.theme,
      resolvedLanguage:
        choice.language === "system" ? pickLanguage(env.systemLanguages) : choice.language,
    };
  }

  function apply(): void {
    state = resolve();
    env.root.dataset.theme = state.resolvedTheme;
    env.root.lang = state.resolvedLanguage;
    for (const [name, value] of Object.entries(accentVars(accentTokens(state.accent))))
      env.root.style.setProperty(name, value);
    env.themeColor?.setAttribute("content", THEME_COLOR[state.resolvedTheme]);
    for (const listener of listeners) listener();
  }

  function save(): void {
    try {
      const vars = accentVars(accentTokens(choice.accent));
      env.storage?.setItem(STORAGE_KEY, JSON.stringify({ ...choice, vars }));
    } catch {
      // Storage full or blocked: the choice still holds for this visit.
    }
  }

  env.systemDark?.addEventListener("change", () => {
    if (choice.theme === "system") apply();
  });
  apply();

  return {
    get: () => state,
    set(patch) {
      const next = validated(patch, choice);
      if (
        next.theme === choice.theme &&
        next.accent === choice.accent &&
        next.language === choice.language
      )
        return;
      choice = next;
      apply();
      save();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let store: AppearanceStore | undefined;

/** The page's appearance store (created on first use, in the browser only). */
export function appearanceStore(): AppearanceStore {
  store ??= createAppearance({
    root: document.documentElement,
    storage: safeStorage(),
    systemDark: window.matchMedia?.("(prefers-color-scheme: dark)") ?? null,
    systemLanguages: navigator.languages ?? [navigator.language],
    themeColor: document.querySelector('meta[name="theme-color"]'),
  });
  return store;
}

function safeStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * A theme chosen on the sign-in screen waits here for the account that signs in next, on the same
 * visit to the page: that account takes it, instead of bringing back its own.
 */
let pending: ThemeChoice | undefined;
export const pendingTheme = () => pending;
export function setPendingTheme(theme: ThemeChoice | undefined): void {
  pending = theme;
}

const SERVER_STATE: AppearanceState = {
  ...DEFAULTS,
  resolvedTheme: "light",
  resolvedLanguage: "en",
};
const noSubscription = () => () => {};

const liveStore = () => (typeof document === "undefined" ? null : appearanceStore());

/** The language in use. Unlike `useAppearance`, a theme or accent change re-renders nothing. */
export function useLanguage(): Language {
  const live = liveStore();
  return useSyncExternalStore(
    live?.subscribe ?? noSubscription,
    () => (live?.get() ?? SERVER_STATE).resolvedLanguage,
    () => SERVER_STATE.resolvedLanguage,
  );
}

/** Current theme, accent and language, with their setters. Re-renders the caller on change. */
export function useAppearance(): AppearanceState & {
  setTheme(theme: ThemeChoice): void;
  setAccent(color: string): void;
  setLanguage(language: LanguageChoice): void;
} {
  const live = liveStore();
  const state = useSyncExternalStore(
    live?.subscribe ?? noSubscription,
    live?.get ?? (() => SERVER_STATE),
    () => SERVER_STATE,
  );
  return {
    ...state,
    setTheme: (theme) => live?.set({ theme }),
    setAccent: (accent) => live?.set({ accent }),
    setLanguage: (language) => live?.set({ language }),
  };
}
