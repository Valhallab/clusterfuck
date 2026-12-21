// Test seams for the API and MCP modules: a guard that hands over a fixed actor, so tests reach
// the business layer's own refusals (forbidden, not_found) without tokens.
import { Hono } from "hono";
import type { ServerModule } from "../../app.ts";
import { type Actor, type AppEnv, checkAccess, type RequestActor } from "../../auth/actor.ts";
import type { Db } from "../../db/db.ts";
import { loadEnv } from "../../env.ts";
import { registerBase } from "../base.ts";
import type { Guard } from "./request.ts";

/** Development token for tests that go through the real guard. */
export const TEST_TOKEN = "nova-dev-token-0123456789abcdefghijklmnop";

/** The actor of a request whose credential always stands. */
export const onRequest = (actor: Actor): RequestActor => ({ recheck: () => {}, ...actor });

export const actingAs =
  (actor: Actor): Guard =>
  (_deps, access) =>
  async (c, next) => {
    checkAccess(actor, access);
    c.set("actor", onRequest(actor));
    await next();
  };

/** An app with only `create(guard)` mounted, acting as `actor`. */
export function mount(db: Db, actor: Actor, create: (guard: Guard) => ServerModule) {
  const app = new Hono<AppEnv>();
  const deps = { db, env: loadEnv({ NODE_ENV: "test" }) };
  registerBase(app, deps);
  create(actingAs(actor)).register(app, deps);
  return app;
}
