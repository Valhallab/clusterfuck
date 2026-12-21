/**
 * Markdown to React elements. `marked` only cuts the text into tokens; the elements are built here,
 * so nothing written in a ticket ever becomes HTML: a tag is shown as text, a link keeps only the
 * addresses of `safeHref`, an image becomes a link (the page loads nothing from another site).
 */
import type { Token, Tokens } from "marked";
import { createElement, Fragment, memo, type ReactNode, use, useMemo } from "react";
import { Link } from "react-router";
import { keyPath } from "@/shell/nav.ts";
import { cx, Prose } from "@/ui/index.ts";
import { KEYS_IN_TEXT } from "./constants.ts";
import { parse, parseLong, SHORT } from "./markdown-parse.ts";
import { safeHref } from "./url.ts";

export type MarkdownProps = {
  text: string;
  /** Space keys that exist: `NV-41` becomes a link only for them. */
  spaces?: readonly string[];
  className?: string;
};

type Context = { spaces: ReadonlySet<string>; link: boolean; depth: number };

/** Text with its ticket and project keys turned into links. */
function linked(text: string, { spaces, link }: Context): ReactNode {
  if (link || spaces.size === 0) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(KEYS_IN_TEXT)) {
    const key = match[0];
    const project = key.startsWith("P-");
    const space = (project ? key.slice(2) : key).split("-")[0] ?? "";
    // `fix/NV-41-menu` or `NV-41.md` names a branch or a file, not the ticket.
    const before = text[match.index - 1] ?? " ";
    const after = text.slice(match.index + key.length, match.index + key.length + 2);
    if (!spaces.has(space) || /[/\-.@#]/.test(before) || /^(?:[-/]\w|\.\w)/.test(after)) continue;
    parts.push(text.slice(last, match.index));
    parts.push(
      <Link key={match.index} to={keyPath(key)}>
        {key}
      </Link>,
    );
    last = match.index + key.length;
  }
  return parts.length === 0 ? text : [...parts, text.slice(last)];
}

const ENTITIES = new Map(
  Object.entries({
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    hellip: "…",
    ndash: "–",
    mdash: "—",
    laquo: "«",
    raquo: "»",
    rarr: "→",
    larr: "←",
    times: "×",
    euro: "€",
    copy: "©",
  }),
);
/** `&amp;` and `&#38;`, that Markdown allows in a text. An unknown one stays as written. */
const decode = (text: string) =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(\w{2,8}));/gi, (whole, dec, hex, name) => {
    if (name) return ENTITIES.get(name) ?? whole;
    const code = dec ? Number(dec) : Number.parseInt(hex as string, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

function anchor(href: string, title: string | null | undefined, children: ReactNode): ReactNode {
  const safe = safeHref(decode(href));
  if (!safe) return children;
  const mail = safe.startsWith("mailto:");
  return (
    <a
      href={safe}
      title={title ? decode(title) : undefined}
      {...(mail ? {} : { target: "_blank", rel: "noopener noreferrer" })}
    >
      {children}
    </a>
  );
}

/** Quotes in lists in quotes: deeper than anyone writes, the rest is shown as it was written. */
const MAX_DEPTH = 50;
function many(tokens: readonly Token[] | undefined, context: Context): ReactNode {
  if (context.depth > MAX_DEPTH) return tokens?.map((token) => token.raw).join("");
  const inside = { ...context, depth: context.depth + 1 };
  return tokens?.map((token, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: a parsed text, its parts never move
    <Fragment key={i}>{one(token, inside)}</Fragment>
  ));
}

function list(token: Tokens.List, context: Context): ReactNode {
  const items = token.items.map((item, i) => {
    const content = many(
      // The box is drawn below; some versions of the parser also give it as a token.
      item.tokens.filter((child) => child.type !== "checkbox"),
      context,
    );
    return (
      // biome-ignore lint/suspicious/noArrayIndexKey: a parsed text, its parts never move
      <li key={i} className={item.task ? "-ml-4.5 list-none" : undefined}>
        {item.task ? (
          <label className="flex items-baseline gap-2 [&>input]:translate-y-0.5">
            <input type="checkbox" checked={item.checked === true} disabled readOnly />
            <span>{content}</span>
          </label>
        ) : (
          content
        )}
      </li>
    );
  });
  return token.ordered ? (
    <ol start={typeof token.start === "number" && token.start !== 1 ? token.start : undefined}>
      {items}
    </ol>
  ) : (
    <ul>{items}</ul>
  );
}

function table(token: Tokens.Table, context: Context): ReactNode {
  return (
    <table>
      <thead>
        <tr>
          {token.header.map((cell, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a parsed text, its parts never move
            <th key={i}>{many(cell.tokens, context)}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {token.rows.map((row, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a parsed text, its parts never move
          <tr key={i}>
            {row.map((cell, j) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a parsed text, its parts never move
              <td key={j}>{many(cell.tokens, context)}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function one(token: Token, context: Context): ReactNode {
  switch (token.type) {
    case "space":
    case "def":
      return null;
    case "heading":
      // The title of the screen is the only `h1`, the panels have the `h2`.
      return createElement(
        `h${Math.min(4, (token as Tokens.Heading).depth + 2)}`,
        null,
        many(token.tokens, context),
      );
    case "paragraph":
      return <p>{many(token.tokens, context)}</p>;
    case "blockquote":
      return <blockquote>{many(token.tokens, context)}</blockquote>;
    case "list":
      return list(token as Tokens.List, context);
    case "table":
      return table(token as Tokens.Table, context);
    case "code":
      return (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a long line is scrolled with the keyboard
        <pre tabIndex={0}>
          <code>{token.text}</code>
        </pre>
      );
    case "hr":
      return <hr />;
    case "br":
      return <br />;
    case "strong":
      return <strong>{many(token.tokens, context)}</strong>;
    case "em":
      return <em>{many(token.tokens, context)}</em>;
    case "del":
      return <del>{many(token.tokens, context)}</del>;
    case "codespan":
      return <code>{token.text}</code>;
    case "link":
      return anchor(token.href, token.title, many(token.tokens, { ...context, link: true }));
    case "image":
      return anchor(token.href, token.title, decode(token.text || token.href));
    case "text":
      return token.tokens ? many(token.tokens, context) : linked(decode(token.text), context);
    case "escape":
      return token.text;
    default:
      // HTML, and anything a later version of the parser may add: the text as it was written.
      return token.raw;
  }
}

/** A description, a note or a comment. Suspends while a long one is parsed. */
export default memo(function Markdown({ text, spaces = [], className }: MarkdownProps) {
  const short = useMemo(() => (text.length > SHORT ? undefined : parse(text)), [text]);
  const tokens = short === undefined ? use(parseLong(text)) : short;
  if (!tokens) return <Prose className={cx("whitespace-pre-line", className)}>{text}</Prose>;
  return (
    <Prose className={className}>
      {many(tokens, { spaces: new Set(spaces), link: false, depth: 0 })}
    </Prose>
  );
});
