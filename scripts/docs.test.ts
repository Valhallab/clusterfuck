// The documents of the repository: every relative link leads to a file, every anchor to a title.
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { it } from "node:test";

const ROOT = join(import.meta.dirname, "..");
const SKIPPED = new Set(["node_modules", "dist", ".tmp", ".git"]);
const files = globSync("**/*.md", { cwd: ROOT, exclude: (name) => SKIPPED.has(name) });

/** The text without its code, where nothing is a link or a title. */
const prose = (file: string) =>
  readFileSync(file, "utf8")
    .replace(/^```[\s\S]*?^```/gm, "")
    .replace(/`[^`\n]*`/g, (code) => code.replace(/[()"[\]]/g, ""));

/** The anchors GitHub gives to the titles of a page. */
const anchors = (text: string) =>
  [...text.matchAll(/^#+ +(.+)$/gm)].map(([, title = ""]) =>
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s_-]/gu, "")
      .replace(/ /g, "-"),
  );

it("documents only link to what exists", () => {
  assert.ok(files.includes("README.md"));
  const broken: string[] = [];
  for (const file of files) {
    for (const [, target = ""] of prose(join(ROOT, file)).matchAll(
      /(?:\]\(|(?:src|href|srcset)=")([^)"\s]+)/g,
    )) {
      if (/^[a-z]+:/i.test(target)) continue;
      const [path = "", anchor] = target.split("#");
      const to = path ? join(ROOT, dirname(file), path) : join(ROOT, file);
      if (relative(ROOT, to).startsWith("..") || !existsSync(to)) broken.push(`${file}: ${target}`);
      else if (anchor && !anchors(prose(to)).includes(anchor)) broken.push(`${file}: ${target}`);
    }
  }
  assert.deepEqual(broken, []);
});
