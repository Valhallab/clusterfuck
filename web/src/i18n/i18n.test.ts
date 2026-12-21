import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { assertSameTexts } from "../../test/dictionaries.ts";
import { LANGUAGES, MESSAGES, pickLanguage, translator } from "./index.ts";

test("every language has the same texts, placeholders and plural pairs", () => {
  assert.deepEqual(Object.keys(MESSAGES).sort(), [...LANGUAGES].sort());
  assertSameTexts(MESSAGES);
});

test("translate: lookup, replacement, plural by language", () => {
  const en = translator(MESSAGES, "en");
  const fr = translator(MESSAGES, "fr");
  assert.equal(en.t("nav.overview"), "Overview");
  assert.equal(fr.t("nav.overview"), "Vue d'ensemble");
  assert.equal(en.t("project.progress", { name: "Nova 1.0" }), "Progress of Nova 1.0");
  assert.equal(fr.t("project.progress", { name: "Nova 1.0" }), "Avancement de Nova 1.0");
  assert.equal(
    en.t("project.progress"),
    "Progress of {name}",
    "a missing value leaves the placeholder",
  );
  const sample = {
    en: { "n.one": "{count} ticket", "n.other": "{count} tickets" },
    fr: { "n.one": "{count} ticket", "n.other": "{count} tickets" },
  };
  assert.equal(translator(sample, "en").plural("n", 1), "1 ticket");
  assert.equal(translator(sample, "en").plural("n", 0), "0 tickets");
  // French counts zero as singular.
  assert.equal(translator(sample, "fr").plural("n", 0), "0 ticket");
  assert.equal(translator(sample, "fr").plural("n", 2), "2 tickets");
});

test("pickLanguage: first supported browser language, English otherwise", () => {
  assert.equal(pickLanguage(["fr-FR", "en"]), "fr");
  assert.equal(pickLanguage(["de", "FR-ca"]), "fr");
  assert.equal(pickLanguage(["en-GB", "fr"]), "en");
  assert.equal(pickLanguage(["ja"]), "en");
  assert.equal(pickLanguage([]), "en");
});

test("the boot script knows the same languages", () => {
  const boot = readFileSync(new URL("../../public/boot.js", import.meta.url), "utf8");
  assert.ok(boot.includes(`const supported = ${JSON.stringify(LANGUAGES).replaceAll(",", ", ")};`));
});
