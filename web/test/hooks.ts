// Lets `node --test` load the interface: compiles .tsx with the compiler the Vite build uses and
// resolves the `@/` alias. Loaded with `--import` by `npm run test:web`.
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";
import { transformSync } from "rolldown/utils";

const SRC = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const target = specifier.startsWith("@/") ? new URL(specifier.slice(2), SRC).href : specifier;
    return nextResolve(target, context);
  },
  load(url, context, nextLoad) {
    if (!url.endsWith(".tsx")) return nextLoad(url, context);
    const file = fileURLToPath(url);
    const out = transformSync(file, readFileSync(file, "utf8"), {
      lang: "tsx",
      jsx: { runtime: "automatic" },
    });
    if (out.errors.length > 0) throw new Error(`${file}: ${out.errors[0]?.message}`);
    return { format: "module", source: out.code, shortCircuit: true };
  },
});
