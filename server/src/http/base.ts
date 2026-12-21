import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ErrorBody } from "#shared/common.ts";
import type { Deps } from "../app.ts";
import type { AppEnv } from "../auth/actor.ts";
import { CoreError } from "../core/errors.ts";
import { VERSION } from "../version.ts";

/** Largest accepted request body. Ticket texts are capped at 100,000 characters. */
export const MAX_BODY_BYTES = 1024 * 1024;

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join("; ");

/** HTTP status of every error code. */
const STATUS: Record<CoreError["code"], ContentfulStatusCode> = {
  invalid: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  unauthorized: 401,
  invalid_credentials: 401,
  invalid_code: 401,
  invalid_passkey: 401,
  invalid_link: 404,
  reauth_required: 403,
  last_factor: 409,
  name_taken: 409,
  passkey_exists: 409,
  flow_expired: 409,
  factor_missing: 409,
  rate_limited: 429,
  busy: 503,
};

export const errorBody = (code: string, message: string): ErrorBody => ({
  error: { code, message },
});

/** Security headers, body limit, error mapping, health check. Registered before every module. */
export function registerBase(app: Hono<AppEnv>, { env }: Deps): void {
  app.use(async (c, next) => {
    await next();
    const h = c.res.headers;
    h.set("Content-Security-Policy", CSP);
    h.set("X-Content-Type-Options", "nosniff");
    h.set("Referrer-Policy", "no-referrer");
    h.set("X-Frame-Options", "DENY");
    h.set("Cross-Origin-Opener-Policy", "same-origin");
    h.set("Cross-Origin-Resource-Policy", "same-origin");
    h.set("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (env.NODE_ENV === "production") h.set("Strict-Transport-Security", "max-age=31536000");
    h.delete("X-Powered-By");
  });

  // Private data, read with a cookie or a token: no browser keeps a copy, whatever the answer.
  for (const path of ["/api/*", "/auth/*", "/mcp"])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "no-store");
    });

  app.use(
    bodyLimit({
      maxSize: MAX_BODY_BYTES,
      onError: (c) =>
        c.json(
          errorBody("too_large", `Request body over ${MAX_BODY_BYTES} bytes: send less at once.`),
          413,
        ),
    }),
  );

  app.onError((err, c) => {
    if (err instanceof CoreError) {
      if (err.code === "unauthorized") c.header("WWW-Authenticate", 'Bearer realm="clusterfuck"');
      if (err.retryAfterSeconds !== undefined)
        c.header("Retry-After", String(err.retryAfterSeconds));
      return c.json(errorBody(err.code, err.message), STATUS[err.code]);
    }
    if (err instanceof HTTPException) return err.getResponse();
    console.error(err);
    return c.json(
      errorBody("internal", "Internal error: try again; if it persists, check the server log."),
      500,
    );
  });

  app.notFound((c) =>
    c.json(errorBody("not_found", `No route ${c.req.method} ${c.req.path}`), 404),
  );

  /** Open to anyone: says nothing but that the server answers, and its version. */
  app.get("/healthz", (c) => c.json({ ok: true, version: VERSION }));
}
