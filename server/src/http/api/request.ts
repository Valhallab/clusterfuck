// Reading a REST request: path parameters, query strings and JSON bodies, each through a
// schema before anything reaches the business layer.
import type { Context, MiddlewareHandler } from "hono";
import type { z } from "zod";
import { fromSearchParams, int } from "#shared/api.ts";
import { Id, LIMITS, line, ProjectKey, TicketKey } from "#shared/common.ts";
import type { Deps } from "../../app.ts";
import type { Access, AppEnv } from "../../auth/actor.ts";
import { invalid, parse } from "../../core/errors.ts";

/** How a module gets its actor (`requireActor`); tests inject their own. */
export type Guard = (deps: Deps, access: Access) => MiddlewareHandler<AppEnv>;

type Ctx = Context<AppEnv>;

const PathId = int.pipe(Id);

const param = (c: Ctx, name: string): string => c.req.param(name) ?? "";

/** `:key` as a ticket id (NV-12, any case). */
export const ticketParam = (c: Ctx) => parse(TicketKey, param(c, "key"));
/** `:key` as a project id (P-NV-3, any case). */
export const projectParam = (c: Ctx) => parse(ProjectKey, param(c, "key"));
/** `:id` as a numeric id. */
export const idParam = (c: Ctx) => parse(PathId, param(c, "id"));
/** `:name` as a label name. */
export const labelParam = (c: Ctx) => parse(line(LIMITS.labelName), param(c, "name"));

/** The query string, parsed by one of the `*Params` schemas of shared/api.ts. */
export function query<S extends z.ZodType>(c: Ctx, schema: S): z.output<S> {
  return parse(schema, fromSearchParams(new URL(c.req.url).searchParams));
}

// The body goes to the business function as parsed JSON: each validates its input with its own
// shared schema and answers `invalid` naming the field.
// biome-ignore lint/suspicious/noExplicitAny: validated by the business function
type Unchecked = any;

/**
 * The JSON object body. Refuses another media type (a form cannot post here) and malformed
 * JSON; its content is left to the business schema.
 */
export async function body(c: Ctx): Promise<Unchecked> {
  const type = c.req.header("content-type") ?? "";
  if (!/^application\/json\s*(;|$)/i.test(type))
    throw invalid("body: send JSON with Content-Type: application/json");
  let value: unknown;
  try {
    value = JSON.parse(await c.req.text());
  } catch {
    throw invalid("body: not valid JSON");
  }
  // It may come long after the guard: a revoked credential must not learn what exists.
  c.get("actor").recheck();
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw invalid("body: must be a JSON object");
  return value;
}
