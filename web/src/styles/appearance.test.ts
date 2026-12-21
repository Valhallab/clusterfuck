import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";
import { accentTokens, accentVars } from "./accent.ts";
import { type AppearanceEnv, createAppearance, STORAGE_KEY, THEME_COLOR } from "./appearance.ts";

type PageOptions = { saved?: string; systemDark?: boolean; languages?: string[] };

/** A page reduced to what the appearance code touches. */
function fakePage({ saved, systemDark = false, languages = ["en-US"] }: PageOptions = {}) {
  const vars = new Map<string, string>();
  const items = new Map<string, string>(saved === undefined ? [] : [[STORAGE_KEY, saved]]);
  const mediaListeners: (() => void)[] = [];
  const media = {
    matches: systemDark,
    addEventListener: (_: string, fn: () => void) => void mediaListeners.push(fn),
  };
  const meta = {
    content: "",
    setAttribute(_: string, value: string) {
      meta.content = value;
    },
  };
  const env = {
    root: {
      lang: "",
      dataset: {} as Record<string, string | undefined>,
      style: { setProperty: (n: string, v: string) => void vars.set(n, v) },
    },
    storage: {
      getItem: (k: string) => items.get(k) ?? null,
      setItem: (k: string, v: string) => void items.set(k, v),
    },
    systemDark: media as unknown as AppearanceEnv["systemDark"],
    systemLanguages: languages,
    themeColor: meta,
  } satisfies AppearanceEnv;
  const setSystemDark = (dark: boolean) => {
    media.matches = dark;
    for (const fn of mediaListeners) fn();
  };
  return { env, vars, items, meta, setSystemDark };
}

const FIRST_VISIT = {
  theme: "system",
  accent: "#C6F135",
  language: "system",
  resolvedTheme: "light",
  resolvedLanguage: "en",
};

test("first visit: system theme, default accent, browser language", () => {
  const light = fakePage();
  assert.deepEqual(createAppearance(light.env).get(), FIRST_VISIT);
  assert.equal(light.env.root.dataset.theme, "light");
  assert.equal(light.env.root.lang, "en");
  assert.equal(light.meta.content, THEME_COLOR.light);
  const dark = fakePage({ systemDark: true, languages: ["fr-FR", "en"] });
  assert.equal(createAppearance(dark.env).get().resolvedTheme, "dark");
  assert.equal(dark.env.root.dataset.theme, "dark");
  assert.equal(dark.env.root.lang, "fr");
});

test("switching theme applies at once, saves, and tells subscribers", () => {
  const page = fakePage();
  const store = createAppearance(page.env);
  let calls = 0;
  const stop = store.subscribe(() => calls++);
  store.set({ theme: "dark" });
  assert.equal(page.env.root.dataset.theme, "dark");
  assert.equal(page.meta.content, THEME_COLOR.dark);
  assert.equal(JSON.parse(page.items.get(STORAGE_KEY) ?? "{}").theme, "dark");
  assert.equal(calls, 1);
  store.set({ theme: "dark" });
  assert.equal(calls, 1, "no change, no notification");
  stop();
  store.set({ theme: "light" });
  assert.equal(calls, 1);
  assert.equal(page.env.root.dataset.theme, "light");
});

test("the system theme is followed live only when chosen", () => {
  const page = fakePage();
  const store = createAppearance(page.env);
  page.setSystemDark(true);
  assert.equal(store.get().resolvedTheme, "dark");
  store.set({ theme: "light" });
  page.setSystemDark(true);
  assert.equal(store.get().resolvedTheme, "light");
  store.set({ theme: "system" });
  assert.equal(store.get().resolvedTheme, "dark");
});

test("changing the accent sets the derived variables and saves them for the boot script", () => {
  const page = fakePage();
  const store = createAppearance(page.env);
  store.set({ accent: "#0b1033" });
  const expected = accentVars(accentTokens("#0B1033"));
  assert.deepEqual(Object.fromEntries(page.vars), expected);
  const saved = JSON.parse(page.items.get(STORAGE_KEY) ?? "{}");
  assert.deepEqual(saved, {
    theme: "system",
    accent: "#0B1033",
    language: "system",
    vars: expected,
  });
});

test("the language follows the browser until one is chosen, and sets <html lang>", () => {
  const page = fakePage({ languages: ["de-DE", "fr-CA", "en"] });
  const store = createAppearance(page.env);
  assert.equal(store.get().resolvedLanguage, "fr", "first supported language of the browser");
  store.set({ language: "en" });
  assert.equal(store.get().resolvedLanguage, "en");
  assert.equal(page.env.root.lang, "en");
  store.set({ language: "system" });
  assert.equal(page.env.root.lang, "fr");
  const unknown = fakePage({ languages: ["ja-JP"] });
  assert.equal(createAppearance(unknown.env).get().resolvedLanguage, "en", "English by default");
});

test("invalid values are ignored, in a change and in storage", () => {
  const page = fakePage({
    saved: '{"theme":"neon","accent":"javascript:alert(1)","language":"xx"}',
  });
  const store = createAppearance(page.env);
  assert.deepEqual(store.get(), FIRST_VISIT);
  store.set({ accent: "url(evil)", theme: "nope" as "dark", language: "tlh" as "fr" });
  assert.deepEqual(store.get(), FIRST_VISIT);
  assert.equal(createAppearance(fakePage({ saved: "{not json" }).env).get().accent, "#C6F135");
});

test("a saved choice comes back on the next visit", () => {
  const first = fakePage();
  createAppearance(first.env).set({ theme: "dark", accent: "#8E7CFF", language: "fr" });
  const second = fakePage({ saved: first.items.get(STORAGE_KEY) });
  assert.deepEqual(createAppearance(second.env).get(), {
    theme: "dark",
    accent: "#8E7CFF",
    language: "fr",
    resolvedTheme: "dark",
    resolvedLanguage: "fr",
  });
});

test("storage that throws does not break the page", () => {
  const page = fakePage();
  page.env.storage.getItem = () => {
    throw new Error("blocked");
  };
  page.env.storage.setItem = () => {
    throw new Error("full");
  };
  const store = createAppearance(page.env);
  store.set({ theme: "dark" });
  assert.equal(page.env.root.dataset.theme, "dark");
});

// The boot script runs before the application: it must reach the same result from the same storage.
function runBoot(saved: string | null, systemDark: boolean, languages = ["en-US"]) {
  const { env, vars, meta } = fakePage({ saved: saved ?? undefined, systemDark, languages });
  const { root } = env;
  const context = {
    document: { documentElement: root, querySelector: () => meta },
    localStorage: env.storage,
    navigator: { languages },
    window: { matchMedia: () => env.systemDark },
  };
  vm.runInNewContext(
    readFileSync(new URL("../../public/boot.js", import.meta.url), "utf8"),
    context,
  );
  return {
    theme: root.dataset.theme,
    lang: root.lang,
    vars: Object.fromEntries(vars),
    meta: meta.content,
  };
}

test("boot script: same theme, variables, language and browser colour as the store", () => {
  const cases = [
    { theme: "dark", language: "fr", systemDark: false, languages: ["en-US"] },
    { theme: "light", language: "system", systemDark: true, languages: ["fr-FR"] },
    { theme: "system", language: "en", systemDark: true, languages: ["fr-FR"] },
    { theme: "system", language: "system", systemDark: false, languages: ["es", "pt"] },
  ] as const;
  for (const c of cases) {
    const page = fakePage({ systemDark: c.systemDark, languages: [...c.languages] });
    const store = createAppearance(page.env);
    store.set({ theme: c.theme, accent: "#FF6F9F", language: c.language });
    const boot = runBoot(page.items.get(STORAGE_KEY) ?? null, c.systemDark, [...c.languages]);
    assert.equal(boot.theme, store.get().resolvedTheme, JSON.stringify(c));
    assert.equal(boot.lang, store.get().resolvedLanguage, JSON.stringify(c));
    assert.deepEqual(boot.vars, Object.fromEntries(page.vars));
    assert.equal(boot.meta, page.meta.content);
  }
});

test("boot script: nothing saved or garbage saved gives the system values and sets no variable", () => {
  assert.deepEqual(runBoot(null, true, ["fr"]), {
    theme: "dark",
    lang: "fr",
    vars: {},
    meta: THEME_COLOR.dark,
  });
  assert.deepEqual(runBoot("{broken", false), {
    theme: "light",
    lang: "en",
    vars: {},
    meta: THEME_COLOR.light,
  });
  const hostile = JSON.stringify({
    theme: "dark",
    language: '"><script>',
    vars: { "--accent": "red;background:url(//evil)", "--accent-ink": "#123456" },
  });
  const boot = runBoot(hostile, false);
  assert.deepEqual(boot.vars, { "--accent-ink": "#123456" });
  assert.equal(boot.lang, "en");
});

test("the browser colours match the page background tokens", () => {
  const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
  const desk = [...css.matchAll(/--desk:\s*(#[0-9A-F]{6})/gi)].map((m) => m[1]);
  assert.deepEqual(desk, [THEME_COLOR.light, THEME_COLOR.dark]);
});
