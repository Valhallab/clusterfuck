/**
 * The parts of a Markdown text. Agents write whatever they are told, and the parser has texts that
 * keep it busy for a minute: a long one is parsed in a worker, stopped when it takes too long.
 */
import { lexer, type Token } from "marked";

/** Most cells the tables of a text may have. */
const MAX_CELLS = 20_000;
/**
 * Whether the tables of a text would fill the memory. The parser fills every row up to the width of
 * the header, so a short text can ask for millions of cells. Counted by excess: every line up to an
 * empty one is a row of the widest table above it.
 */
function tooWide(text: string): boolean {
  let columns = 0;
  let cells = 0;
  for (const line of text.split(/\r\n|\r|\n/)) {
    if (/^ *$/.test(line)) columns = 0;
    else if (line.includes("-") && !/[^\s|:>-]/.test(line))
      columns = Math.max(columns, line.split("|").length);
    cells += columns;
  }
  // A cell that was written takes two characters.
  return cells > Math.min(MAX_CELLS, text.length);
}

/** The parts of a text, or null when it cannot be parsed: it is then shown as it was written. */
export function parse(text: string): Token[] | null {
  if (tooWide(text)) return null;
  try {
    // A plain list: the parser adds the link definitions to it.
    return [...lexer(text, { gfm: true, breaks: true })];
  } catch {
    // Thousands of nested quotes exhaust the stack of the parser.
    return null;
  }
}

/** Up to this length, the worst text takes a tenth of a second. */
export const SHORT = 5_000;
/** Milliseconds, the loading of the worker included. The page stays free meanwhile. */
const PATIENCE = 4_000;

let worker: Worker | undefined;
function ask(text: string): Promise<Token[] | null> {
  worker ??= new Worker(new URL("./markdown-worker.ts", import.meta.url), { type: "module" });
  const current = worker;
  return new Promise((resolve) => {
    const giveUp = () => {
      current.terminate();
      worker = undefined;
      resolve(null);
    };
    const timer = setTimeout(giveUp, PATIENCE);
    current.onerror = giveUp;
    current.onmessage = ({ data }: MessageEvent<Token[] | null>) => {
      clearTimeout(timer);
      resolve(data);
    };
    current.postMessage(text);
  });
}

const KEPT = 50;
const asked = new Map<string, Promise<Token[] | null>>();
let last: Promise<unknown> = Promise.resolve();
/** The parts of a long text, one text at a time. The same text gives the same promise. */
export function parseLong(text: string): Promise<Token[] | null> {
  const known = asked.get(text);
  if (known) return known;
  const parts = last.then(() => ask(text));
  last = parts;
  asked.set(text, parts);
  if (asked.size > KEPT) asked.delete(asked.keys().next().value ?? "");
  return parts;
}
