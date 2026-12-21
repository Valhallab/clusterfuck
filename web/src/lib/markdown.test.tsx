import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import Markdown from "./markdown.tsx";
import { parse, SHORT } from "./markdown-parse.ts";

const html = (text: string, spaces = ["NV", "LAB"]) =>
  renderToStaticMarkup(
    <MemoryRouter>
      <Markdown text={text} spaces={spaces} />
    </MemoryRouter>,
  ).replace(/^<div class="prose">|<\/div>$/g, "");

test("raw HTML is shown as text, never run", () => {
  for (const text of [
    "<script>alert(1)</script>",
    "before <img src=x onerror=alert(1)> after",
    '<a href="javascript:alert(1)">x</a>',
    "<details><summary>x</summary>\n\n<iframe src='https://nova.example'></iframe>\n\n</details>",
    "<svg/onload=alert(1)>",
    "&lt;script&gt;alert(1)&lt;/script&gt;",
  ]) {
    const out = html(text);
    assert.doesNotMatch(out, /<(script|img|a|iframe|svg|details|summary)\b/i, text);
    assert.match(out, /&lt;/);
  }
});

test("only web and mail addresses become links, all closed to the opener", () => {
  for (const href of [
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "java&#115;cript:alert(1)",
    "data:text/html,x",
    "vbscript:x",
    "file:///etc/passwd",
    "/relative",
    "//nova.example",
  ])
    assert.doesNotMatch(html(`[text](${href})`), /<a\b/, href);
  assert.equal(
    html("[Nova](https://nova.example/a?b=1&c=2)"),
    '<p><a href="https://nova.example/a?b=1&amp;c=2" target="_blank" rel="noopener noreferrer">Nova</a></p>',
  );
  assert.match(html("https://nova.example"), /<a href="https:\/\/nova\.example\/" target="_blank"/);
  assert.match(
    html("[mail](mailto:camille@nova.example)"),
    /<a href="mailto:camille@nova\.example">/,
  );
});

test("an image is a link: nothing is loaded from another site", () => {
  const out = html("![capture](https://nova.example/a.png)");
  assert.doesNotMatch(out, /<img/);
  assert.match(out, /<a href="https:\/\/nova\.example\/a\.png"[^>]*>capture<\/a>/);
  assert.equal(html("![capture](javascript:x)"), "<p>capture</p>");
});

test("ticket and project keys of known spaces become links", () => {
  assert.equal(
    html("See NV-41, (LAB-7) and P-NV-3."),
    '<p>See <a href="/tickets/NV-41" data-discover="true">NV-41</a>, (<a href="/tickets/LAB-7" data-discover="true">LAB-7</a>) and <a href="/projects/P-NV-3" data-discover="true">P-NV-3</a>.</p>',
  );
  for (const text of [
    "UTF-8 and SHA-256",
    "`NV-41`",
    "```\nNV-41\n```",
    "fix/NV-41-menu",
    "NV-41-menu",
    "NV-41.md",
    "NV-041",
  ])
    assert.doesNotMatch(html(text), /<a\b/, text);
  assert.match(html("**NV-41**"), /<strong><a /);
  // Inside a link, the link wins.
  assert.equal(html("[NV-41](https://nova.example)").match(/<a /g)?.length, 1);
});

test("the usual Markdown: headings under the title, lists, boxes, tables, code", () => {
  assert.match(html("# One\n\n## Two\n\n#### Four"), /<h3>One<\/h3><h4>Two<\/h4><h4>Four<\/h4>/);
  assert.match(html("- [x] done\n- [ ] not"), /checked=""[^>]*\/><span>done[\s\S]*<span>not/);
  assert.match(html("3. a\n4. b"), /<ol start="3"><li>a<\/li>/);
  assert.match(html("| a | b |\n|---|---|\n| 1 | `2` |"), /<th>a<\/th>[\s\S]*<td><code>2<\/code>/);
  assert.match(html("```js\nif (a < b) {}\n```"), /<code>if \(a &lt; b\) \{\}<\/code>/);
  assert.equal(html("a &amp; b &copy; &#233; &toString;"), "<p>a &amp; b © é &amp;toString;</p>");
  assert.equal(html("one\ntwo"), "<p>one<br/>two</p>");
  assert.equal(html("\\*not\\* bold"), "<p>*not* bold</p>");
});

test("a text made to block the page is shown as it was written", () => {
  const table = (columns: number) => `|${"a|".repeat(columns)}\n|${"-|".repeat(columns)}\n`;
  for (const text of [
    ">".repeat(SHORT),
    "- ".repeat(SHORT / 2),
    `${"*".repeat(2_000)}a${"*".repeat(2_000)}`,
    table(200) + "x\n".repeat(400),
    `a${" ".repeat(SHORT - 2)}b`,
  ]) {
    const start = performance.now();
    const out = html(text);
    assert.ok(performance.now() - start < 1_000, `slow: ${text.slice(0, 20)}`);
    assert.ok(out.length < 6 * text.length, `large: ${text.slice(0, 20)}`);
  }
  for (const text of [
    table(1_250) + "x\n".repeat(45_000),
    // Lines that look empty but belong to the table, and tables inside a quote.
    table(1_250) + "\t\nx\n".repeat(20_000),
    `${table(1_250)}${"x\n".repeat(1_000)}\n`.replace(/^/gm, "> "),
  ])
    assert.equal(parse(text), null);
  // A long ordinary table stays a table.
  const rows = "| a | b | c | d |\n".repeat(2_000);
  assert.equal(parse(`| 1 | 2 | 3 | 4 |\n|---|---|---|---|\n${rows}`)?.[0]?.type, "table");
  assert.match(html("a|b\n-|-\n1|2"), /^<table>/);
  assert.match(html(`${"> ".repeat(20)}deep`), /<blockquote><p>deep<\/p><\/blockquote>/);
});
