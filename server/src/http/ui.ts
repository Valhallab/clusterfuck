import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Hono } from "hono";
import type { Deps } from "../app.ts";
import type { AppEnv } from "../auth/actor.ts";

/** Built interface (vite build). */
export const UI_DIR = join(import.meta.dirname, "../../../dist/web");

/** Paths that never fall back to the interface. */
const SERVER_PATHS = /^\/(api|auth|mcp|healthz)(\/|$)/;

/**
 * Serves the built interface in production: files from dist/web (hashed assets cached for a
 * year, the others checked again each time), and index.html for every other GET so the client
 * router handles the path.
 * In development Vite serves the interface and proxies the server paths.
 */
export function registerUi(app: Hono<AppEnv>, { env }: Deps, dir = UI_DIR): void {
  if (env.NODE_ENV !== "production" && !existsSync(join(dir, "index.html"))) return;
  const index = join(dir, "index.html");
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  const files = serveStatic({
    root: dir,
    // Files outside assets/ keep their name from one build to the next (boot.js). Without this
    // line a proxy that caches by extension serves the old one for hours after a deployment.
    onFound: (_path, c) => {
      if (!c.req.path.startsWith("/assets/")) c.header("Cache-Control", "no-cache");
    },
  });
  app.use("*", async (c, next) => (SERVER_PATHS.test(c.req.path) ? next() : files(c, next)));
  let html: string | undefined;
  app.get("*", (c) => {
    if (SERVER_PATHS.test(c.req.path)) return c.notFound();
    html ??= existsSync(index) ? readFileSync(index, "utf8") : undefined;
    if (html === undefined) return c.notFound();
    c.header("Cache-Control", "no-cache");
    return c.html(html);
  });
}
