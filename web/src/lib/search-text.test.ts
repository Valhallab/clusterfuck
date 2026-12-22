import assert from "node:assert/strict";
import { test } from "node:test";
import { marked, reason, searchWords } from "./search-text.ts";

const typedIn = (text: string, typed: string) =>
  marked(text, searchWords(typed))
    .filter((part) => part.typed)
    .map((part) => part.text);

test("the words typed are read as the index reads them: no case, no accent, no sign", () => {
  assert.deepEqual(searchWords("  Déjà vu_42, NV-7 "), ["deja", "vu", "42", "nv", "7"]);
  assert.deepEqual(searchWords("…"), []);
});

test("a title shows the letters typed: whole words, and the beginning of one for the last", () => {
  assert.deepEqual(typedIn("Print the poster, then the printed cards", "the print"), [
    "Print",
    "the",
    "the",
    "print",
  ]);
  // Not inside a word, and a whole word is not the beginning of a longer one.
  assert.deepEqual(typedIn("Reprint the posters", "print"), []);
  assert.deepEqual(typedIn("Posters and a poster", "poster booth"), ["poster"]);
  // Accents: typed without, written with, in one character or two.
  assert.deepEqual(typedIn("Écran de démarrage", "dem"), ["dém"]);
  assert.deepEqual(typedIn("démarrage", "de"), ["dé"]);
  assert.deepEqual(
    marked("Écran de démarrage", ["ecran"]).map((part) => part.text),
    ["Écran", " de démarrage"],
  );
  assert.deepEqual(marked("Credits", []), [{ text: "Credits", typed: false }]);
});

test("the excerpt is kept for what the title does not show", () => {
  const typed = searchWords("printer quote");
  // Every word is in the title: nothing to add.
  assert.equal(reason("Ask the printer for a quote", "Ask the [printer] for a [quote]", typed), "");
  // The excerpt is the title again.
  assert.equal(reason("Ask the printer", "Ask the [printer]", typed), "");
  assert.equal(reason("Booth", "", typed), "");
  assert.equal(
    reason("Cards for the booth", "…sent to the [printer], who gave a [quote] on…", typed),
    "…sent to the printer, who gave a quote on…",
  );
});

test("the excerpt reads as a sentence: the line of the match, without what Markdown adds", () => {
  const typed = searchWords("printer");
  assert.equal(
    reason(
      "Cards for the booth",
      "## Plan\n\n- [ ] ask the **[printer]** for `300` cards\n- [x] pick the paper",
      typed,
    ),
    "ask the printer for 300 cards",
  );
  // A heading is kept when the match is in it; two lines with a match are both there.
  assert.equal(
    reason("Cards", "# The [printer]\nsome text\n> the [printer] answers on Monday", typed),
    "The printer … the printer answers on Monday",
  );
  // A link shows its text, even when the excerpt ends inside its address.
  assert.equal(
    reason("Cards", "see [the [printer] page](https://example.com/p) first", typed),
    "see the printer page first",
  );
  assert.equal(
    reason("Cards", "see [the [printer] page](https://exa…", typed),
    "see the printer page…",
  );
  // A link left open takes nothing with it.
  assert.equal(
    reason("Cards", "see [docs]( and the [printer] here", typed),
    "see [docs]( and the printer here",
  );
  // Brackets written in the ticket are not the server's marks.
  assert.equal(
    reason("Cards", "the [beta] cards of the [printer]", typed),
    "the [beta] cards of the printer",
  );
  // A long rule before the match does not hide it.
  assert.equal(
    reason("Cards", `intro\n${"=".repeat(1200)}\nask the [printer] today`, typed),
    "ask the printer today",
  );
  // Nothing read as a match here: the excerpt is shown whole rather than lost.
  assert.equal(reason("Cards", "first line\nsecond line", typed), "first line … second line");
});

test("a hostile text is read at once: no excerpt keeps the page waiting", () => {
  const typed = searchWords("printer");
  const started = performance.now();
  for (const sign of ["[", "](", "*", "`", "#", "> ", "- ", "\u0301"])
    reason("Cards", `${sign.repeat(200_000)} the [printer]`, typed);
  marked("a\u0301".repeat(200_000), typed);
  // (Accents of two kinds in turn: putting them in order is slow on a long run.)
  reason("Cards", `the [printer] a${"\u0301\u0316".repeat(50_000)}`, typed);
  // (A title that came without a limit of length, from an import.)
  const long = `Printer a${"\u0301\u0316".repeat(50_000)}`;
  assert.equal(marked(long, typed)[0]?.text, "Printer");
  reason(long, "the [printer] page", searchWords("printer page"));
  // As many marks as the text has letters: the page would have to draw every one.
  const marks = marked(reason("Cards", `[printer] ${"a\uE000".repeat(50_000)}`, ["a"]), ["a"]);
  assert.ok(marks.length < 1100);
  assert.ok(performance.now() - started < 2000);
});
