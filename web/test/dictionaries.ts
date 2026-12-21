import assert from "node:assert/strict";

const holes = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

/** Every language has the texts of English, none empty, with the same placeholders and plurals. */
export function assertSameTexts(
  dictionaries: { en: Record<string, string> } & Record<string, Record<string, string>>,
) {
  const { en } = dictionaries;
  for (const key of Object.keys(en)) {
    const [, base, form] = /^(.*)\.(one|other)$/.exec(key) ?? [];
    if (form) assert.ok(`${base}.${form === "one" ? "other" : "one"}` in en, `${key} has no pair`);
  }
  for (const [language, texts] of Object.entries(dictionaries)) {
    assert.deepEqual(Object.keys(texts).sort(), Object.keys(en).sort(), language);
    for (const [key, text] of Object.entries(texts)) {
      assert.ok(text.trim().length > 0, `${language} ${key} is empty`);
      assert.deepEqual(holes(text), holes(en[key] ?? ""), `${language} ${key}`);
    }
  }
}
