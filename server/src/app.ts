import { Hono } from "hono";
import type { AppEnv } from "./auth/actor.ts";
import type { Db } from "./db/db.ts";
import type { Env } from "./env.ts";
import { apiModule } from "./http/api/module.ts";
import { authModule } from "./http/auth/index.ts";
import { registerBase } from "./http/base.ts";
import { registerUi } from "./http/ui.ts";
import { whoamiModule } from "./http/whoami.ts";
import { mcpModule } from "./mcp/module.ts";

/** What a module receives to register its routes. */
export type Deps = { db: Db; env: Env };

/**
 * A server module adds its routes (under its own path) to the app. What it must say or write once
 * when the server starts goes in `start`: building the routes prints and writes nothing.
 */
export type ServerModule = {
  name: string;
  register: (app: Hono<AppEnv>, deps: Deps) => void;
  start?: (deps: Deps) => void;
};

/**
 * Server modules, in order. To plug a module: one import above, one entry here.
 * Nothing else in this file changes.
 */
export const modules: ServerModule[] = [whoamiModule, authModule, apiModule, mcpModule];

/** Builds the application. `extra` lets tests mount modules of their own. */
export function createApp(deps: Deps, extra: readonly ServerModule[] = []): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  registerBase(app, deps);
  for (const m of [...modules, ...extra]) m.register(app, deps);
  registerUi(app, deps);
  return app;
}

/** Start-up step of every module: main.ts calls it once, before listening. */
export function startModules(deps: Deps): void {
  for (const m of modules) m.start?.(deps);
}
