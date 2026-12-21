import type { StandardSchemaWithJSON } from "@modelcontextprotocol/server";
import type { z } from "zod";

type Json = Record<string, unknown>;
type IO = "input" | "output";

const SAFE = Number.MAX_SAFE_INTEGER;

/** Keys an agent does not need to write a valid call: the server still enforces them. */
const INPUT_ONLY_LIMITS = new Set([
  "maxLength",
  "minLength",
  "maxItems",
  "minItems",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
]);

/**
 * Shrinks a generated JSON Schema. Both sides: no `$schema`, no safe-integer bounds.
 * Input side only (what the agent reads on every session): no size limits, no
 * `additionalProperties: false`, `type` dropped next to `enum`, nullable `anyOf` folded into
 * `type: [t, "null"]`. The zod schema behind it still validates every call strictly.
 */
function shrink(node: unknown, io: IO): unknown {
  if (Array.isArray(node)) return node.map((n) => shrink(n, io));
  if (node === null || typeof node !== "object") return node;
  const out: Json = {};
  for (const [k, v] of Object.entries(node as Json)) {
    if (k === "$schema") continue;
    if ((k === "maximum" && v === SAFE) || (k === "minimum" && v === -SAFE)) continue;
    if (io === "input") {
      if (INPUT_ONLY_LIMITS.has(k)) continue;
      if (k === "additionalProperties" && v === false) continue;
    }
    out[k] = shrink(v, io);
  }
  if (io === "input") {
    if (out.enum && out.type === "string") delete out.type;
    const any = out.anyOf as Json[] | undefined;
    if (any?.length === 2) {
      const [a, b] = any;
      const single = (x: Json | undefined) =>
        x !== undefined && Object.keys(x).length === 1 && typeof x.type === "string";
      if (single(a) && b?.type === "null") {
        delete out.anyOf;
        out.type = [a?.type, "null"];
      }
    }
  }
  return out;
}

/**
 * A zod schema the MCP SDK validates with as usual, but whose advertised JSON Schema is
 * shrunk (see `shrink`) and computed once per target, not on every request.
 */
export function lean<S extends z.ZodType>(
  schema: S,
): StandardSchemaWithJSON<z.input<S>, z.output<S>> {
  type Std = StandardSchemaWithJSON<z.input<S>, z.output<S>>["~standard"];
  const std = schema["~standard"] as unknown as Std;
  const done = new Map<string, Json>();
  const json = (io: IO) => (o: Parameters<Std["jsonSchema"]["input"]>[0]) => {
    const key = `${io} ${o.target}`;
    let out = done.get(key);
    if (!out) {
      out = shrink(std.jsonSchema[io](o), io) as Json;
      done.set(key, out);
    }
    return out;
  };
  return { "~standard": { ...std, jsonSchema: { input: json("input"), output: json("output") } } };
}
