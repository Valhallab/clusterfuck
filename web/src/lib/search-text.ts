/** What a search result shows of a ticket: the letters that were typed, and a readable excerpt. */

/**
 * As the search index reads a text: no case, no accent. Accents written apart go first: taking
 * letters apart puts the accents that follow them in order, which is slow on a long run of them.
 */
const fold = (text: string) =>
  text.replace(/\p{M}/gu, "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
/** A word of the index: letters and digits, whatever stands between them parts two words. */
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu;

/** The words typed, as the server looks for them: whole ones, the last one as a beginning. */
export const searchWords = (typed: string): string[] => fold(typed).match(WORD) ?? [];

/** How many characters of `word` were typed: all of it, its beginning for the last word, or none. */
function typedLength(word: string, typed: readonly string[]): number {
  const read = fold(word);
  const last = typed.at(-1) ?? "";
  if (typed.includes(read)) return word.length;
  if (!last || !read.startsWith(last)) return 0;
  let length = 0;
  let seen = 0;
  for (const char of word) {
    // (An accent written apart stays with its letter.)
    if (seen >= last.length && !/\p{M}/u.test(char)) break;
    seen += fold(char).length;
    length += char.length;
  }
  return length;
}

export type Part = { text: string; typed: boolean };

/** `text` cut where it holds what was typed. */
export function marked(text: string, typed: readonly string[]): Part[] {
  const parts: Part[] = [];
  let from = 0;
  for (const word of text.matchAll(WORD)) {
    const length = typedLength(word[0], typed);
    if (!length) continue;
    if (word.index > from) parts.push({ text: text.slice(from, word.index), typed: false });
    parts.push({ text: text.slice(word.index, word.index + length), typed: true });
    from = word.index + length;
  }
  if (from < text.length) parts.push({ text: text.slice(from), typed: false });
  return parts;
}

const holdsOne = (text: string, typed: readonly string[]) =>
  marked(text, typed).some((part) => part.typed);

/** Whether every word typed is in `text`. */
function holdsAll(text: string, typed: readonly string[]): boolean {
  const read = searchWords(text);
  return typed.every((word, i) =>
    i === typed.length - 1 ? read.some((one) => one.startsWith(word)) : read.includes(word),
  );
}

/** A line of Markdown as a reader would say it: no heading sign, list mark, link address or code tick. */
const plain = (line: string) =>
  line
    .replace(/^\s*(?:>\s*)*(?:#{1,6}\s+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)?/, "")
    // (The address of a link may be cut by the end of the excerpt. It holds no space: a bracket
    // left open by mistake does not take the rest of the line with it.)
    .replace(/!?\[([^[\]]*)\]\([^)\s[\]]*(\)|$)/g, (_, text: string, whole: string) =>
      whole ? text : `${text}…`,
    )
    .replace(/`|\*\*|__|~~/g, "")
    .replace(/\*(?=\S)|(?<=\S)\*/g, "");

/**
 * The server's excerpt is a dozen words and whatever stands between them, which has no limit.
 * One line of it is shown: only this much is read, around its first match, so a text written to
 * be slow or to fill the page with marks costs nothing.
 */
const READ = 1000;

/**
 * What tells why a ticket was found, when its title does not: the server's excerpt, made readable.
 * Empty when the title holds every word typed, or when the excerpt only repeats the title.
 */
export function reason(title: string, snippet: string, typed: readonly string[]): string {
  if (!snippet || holdsAll(title, typed)) return "";
  const from = Math.max(0, snippet.search(/\[[^[\]]+\]/) - READ / 2);
  const lines = `${from ? "…" : ""}${snippet.slice(from, from + READ)}`
    // The server writes each match between brackets. Brackets of the text itself stay.
    .replace(/\[([^[\]]+)\]/g, (all, found: string) =>
      (found.match(WORD) ?? []).every((word) => typedLength(word, typed)) ? found : all,
    )
    .split("\n");
  // Only the lines that hold a match: a heading or a list item next to it says nothing more.
  const found = lines.filter((line) => holdsOne(line, typed));
  const text = (found.length ? found : lines).map(plain).join(" … ").replace(/\s+/g, " ").trim();
  return title.includes(text.replace(/^…|…$/g, "").trim()) ? "" : text;
}
