/**
 * The interface dictionary: English by default, French when the browser asks for it, and the
 * person's own choice in the settings. No library: a lookup, `{name}` replacement, plural pairs.
 *
 *   const t = useT();
 *   t("nav.tickets")                              // "Tickets"
 *   t("project.progress", { name: "Nova 1.0" })   // "Progress of Nova 1.0"
 *
 * A text that is not in every language is a type error (`Messages`) and a failing test.
 * Another set of texts (a lazy-loaded page) gets its own hook with `useDictionaries`.
 */
import { useLanguage } from "@/styles/appearance.ts";
import { en, type MessageKey, type Messages } from "./en.ts";
import { fr } from "./fr.ts";
import type { Language } from "./languages.ts";

export type { MessageKey, Messages } from "./en.ts";
export * from "./languages.ts";

export type Values = Readonly<Record<string, string | number>>;
export type Translate<K extends string> = (key: K, values?: Values) => string;
/** Keys that have a `.one` and `.other` form, without the suffix. */
type PluralKey<K extends string> = K extends `${infer Base}.other` ? Base : never;
export type TranslatePlural<K extends string> = (
  key: PluralKey<K>,
  count: number,
  values?: Values,
) => string;

function fill(text: string, values?: Values): string {
  if (!values) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

/** Lookup functions for one language of a set of dictionaries. */
export function translator<K extends string>(dictionaries: Dictionaries<K>, language: Language) {
  const messages = dictionaries[language];
  const t: Translate<K> = (key, values) => fill(messages[key], values);
  const rules = new Intl.PluralRules(language);
  const plural: TranslatePlural<K> = (key, count, values) => {
    const form = rules.select(count) === "one" ? "one" : "other";
    return fill(messages[`${key}.${form}` as K], { count, ...values });
  };
  return { t, plural };
}

type Bound<K extends string> = Translate<K> & {
  plural: TranslatePlural<K>;
  /** A share out of 100, written the way of the language ("94%", "94 %"). */
  percent(value: number): string;
  language: Language;
};
type Dictionaries<K extends string> = Record<Language, Record<K, string>>;

// One bound function per set of dictionaries and language, so `t` is stable between renders.
const bound = new WeakMap<object, Map<Language, unknown>>();

/**
 * The texts of a set of dictionaries in the current language: returns `t`, with `t.plural` and
 * `t.language`. Pass a module-level constant.
 */
export function useDictionaries<K extends string>(dictionaries: Dictionaries<K>): Bound<K> {
  const language = useLanguage();
  let byLanguage = bound.get(dictionaries);
  if (!byLanguage) {
    byLanguage = new Map();
    bound.set(dictionaries, byLanguage);
  }
  let t = byLanguage.get(language) as Bound<K> | undefined;
  if (!t) {
    const made = translator(dictionaries, language);
    const share = new Intl.NumberFormat(language, { style: "percent" });
    t = Object.assign(made.t, {
      plural: made.plural,
      percent: (value: number) => share.format(Math.round(value) / 100),
      language,
    });
    byLanguage.set(language, t);
  }
  return t;
}

export const MESSAGES: Record<Language, Messages> = { en, fr };

/** The interface texts in the current language. Re-renders the caller when the language changes. */
export function useT(): Bound<MessageKey> {
  return useDictionaries<MessageKey>(MESSAGES);
}
