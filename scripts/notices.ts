// npm run notices: writes THIRD_PARTY_NOTICES.md, the licences of the code and fonts served to
// browsers. The list is read from the build itself, and a test fails when the file is out of date.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { build } from "vite";

const ROOT = join(import.meta.dirname, "..");
export const NOTICES = join(ROOT, "THIRD_PARTY_NOTICES.md");

const HEAD = `# Third-party notices

Clusterfuck is published under the [MIT licence](LICENSE). The application it serves to browsers
contains the work of others, listed here with their licences.

This file is written by \`npm run notices\`.

## Fonts

- Instrument Sans, SIL Open Font License 1.1: [licence](web/src/styles/fonts/LICENSE-instrument-sans.txt)
- Departure Mono, SIL Open Font License 1.1: [licence](web/src/styles/fonts/LICENSE-departure-mono.txt)

## Code copied into this repository

- Liquid Glass, by Bilal Abdullah Gürşen, MIT: [licence](web/src/ui/glass/vendor/LICENSE),
  [what was changed](web/src/ui/glass/vendor/README.md). Its wave model and renderer are by Jakub
  Antalik, MIT, with their notice at the top of
  [each](web/src/ui/glass/vendor/glass-wave-model.ts) [file](web/src/ui/glass/vendor/glass-wave-renderer.ts).

## Packages bundled in the application
`;

type Licence = { name: string; identifier: string | null; text: string | null };

/** The packages whose code ends up in the files of the build, with their licences. */
async function bundledPackages(): Promise<Licence[]> {
  const fileName = "licences.json";
  const result = await build({
    configFile: join(ROOT, "vite.config.ts"),
    root: join(ROOT, "web"),
    logLevel: "silent",
    build: { write: false, license: { fileName } },
  });
  const list = [result]
    .flat()
    .flatMap((r) => ("output" in r ? r.output : []))
    .find((file) => file.fileName === fileName);
  if (list?.type !== "asset") throw new Error("The build gave no list of licences.");
  return JSON.parse(String(list.source));
}

/** The whole file. Packages under the same text, to the letter, share it. */
export async function notices(): Promise<string> {
  // Tailwind is a style sheet: the build does not name it among its packages.
  const tailwind: Licence = {
    name: "tailwindcss",
    identifier: "MIT",
    text: readFileSync(join(ROOT, "node_modules/tailwindcss/LICENSE"), "utf8"),
  };
  const byText = new Map<string, string[]>();
  for (const { name, identifier, text } of [...(await bundledPackages()), tailwind]) {
    const licence = text?.trim() ?? `Licence: ${identifier}`;
    byText.set(licence, [...(byText.get(licence) ?? []), `${name} (${identifier})`]);
  }
  const sections = [...byText].map(
    ([text, names]) => `### ${names.join(", ")}\n\n\`\`\`text\n${text}\n\`\`\`\n`,
  );
  return `${HEAD}\n${sections.join("\n")}`;
}

if (import.meta.main) {
  writeFileSync(NOTICES, await notices());
  console.log("THIRD_PARTY_NOTICES.md is up to date.");
}
