import type { Context, MiddlewareHandler } from "hono";
import { getCookie } from "hono/cookie";
import { ActorLabel } from "#shared/actors.ts";
import type { ActorKind } from "#shared/common.ts";
import { forbidden, invalid, unauthorized } from "../core/errors.ts";
import type { Db } from "../db/db.ts";
import type { Env } from "../env.ts";
import { authConfig } from "./config.ts";
import { sameBytes } from "./secrets.ts";
import { findSession, type LiveSession } from "./sessions.ts";
import { tokenActor } from "./tokens.ts";

/**
 * Who is acting. Every business function receives one.
 * `spaces` is "all" or the list of space keys the actor may read and write.
 */
export type Actor = {
  id: number;
  kind: ActorKind;
  name: string;
  /** Free label of the session ("Nightly triage"), stored with each write. */
  label: string | null;
  canWrite: boolean;
  spaces: "all" | readonly string[];
  /**
   * Throws `unauthorized` once the credential of the request is revoked. The body of a request may
   * arrive long after its headers, so passing the guard is not enough: every write calls it.
   * Absent when no request stands behind the actor (import, commands, tests).
   */
  recheck?: () => void;
};

/** The actor of a request: its credential can always be checked again. */
export type RequestActor = Actor & Required<Pick<Actor, "recheck">>;

export type Access = "read" | "write";

/** Hono environment shared by every module. */
export type AppEnv = { Variables: { actor: RequestActor } };

/** Header a session uses to name itself; optional, 60 characters at most. */
export const LABEL_HEADER = "x-actor-label";

export const DEV_ACTOR_NAME = "Development token";

/** What a credential proves; the request adds its label and its recheck. */
export type Identity = Omit<Actor, "label" | "recheck">;

/** Who is calling; `session` is set when the session cookie (not a bearer token) proved it. */
export type Authenticated = { actor: Identity; session?: LiveSession };

/**
 * Who is calling, and how. With an `Authorization` header: an agent token (`Bearer cf_…`), or the
 * development token outside production; an invalid header never falls back to the cookie.
 * Without it: the complete session of the session cookie (a login waiting for its second factor
 * uses another cookie and is never an actor).
 */
export function authenticate(c: Context, db: Db, env: Env): Authenticated | null {
  const cfg = authConfig(env);
  const header = c.req.header("authorization");
  if (header !== undefined) {
    const token = bearer(header);
    if (!token) return null;
    const agent = tokenActor(db, token);
    if (agent) return { actor: agent };
    if (cfg.devToken && sameSecret(token, cfg.devToken))
      return { actor: { ...devActor(db), canWrite: true, spaces: "all" } };
    return null;
  }
  const session = cookieSession(c, db, env);
  if (!session) return null;
  return {
    actor: {
      id: session.actor_id,
      kind: "human",
      name: session.actor_name,
      canWrite: true,
      spaces: "all",
    },
    session,
  };
}

/** The complete session behind the session cookie, if any. */
export function cookieSession(c: Context, db: Db, env: Env): LiveSession | null {
  const token = getCookie(c, authConfig(env).sessionCookie);
  return token ? findSession(db, token) : null;
}

/** Resolves the caller from the request, or null when it brings no valid credential. */
export function resolveActor(c: Context, db: Db, env: Env): Identity | null {
  return authenticate(c, db, env)?.actor ?? null;
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * CSRF guard for cookie-authenticated writes: the request must come from PUBLIC_ORIGIN
 * (`Origin`, or `Sec-Fetch-Site: same-origin` when a browser sends no Origin). Sibling
 * subdomains are same-site, not same-origin: refused.
 */
function isSameOrigin(c: Context, env: Env): boolean {
  const origin = c.req.header("origin");
  if (origin !== undefined) return origin === authConfig(env).origin;
  return c.req.header("sec-fetch-site") === "same-origin";
}

export function checkOrigin(c: Context, env: Env): void {
  if (!SAFE_METHODS.has(c.req.method) && !isSameOrigin(c, env))
    throw forbidden(
      `Cross-site request refused: send it from ${authConfig(env).origin} (Origin header), or use a bearer token.`,
    );
}

/** Throws `forbidden` unless the actor may perform this kind of access. */
export function checkAccess(actor: Actor, access: Access): void {
  if (access === "write" && !actor.canWrite)
    throw forbidden("This token is read-only: use a token with write access.");
}

/**
 * Route guard. `app.get(path, requireActor(deps, "read"), handler)`, then `c.get("actor")`.
 * 401 without a valid credential, 403 when write access is needed and missing or when a
 * cookie-authenticated write comes from another origin (CSRF), 400 when the label header is malformed.
 */
export function requireActor(
  deps: { db: Db; env: Env },
  access: Access,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const identify = () => {
      const auth = authenticate(c, deps.db, deps.env);
      if (!auth)
        throw unauthorized(
          "Missing or invalid credential: send Authorization: Bearer <token>, or sign in.",
        );
      return auth;
    };
    const auth = identify();
    if (auth.session) checkOrigin(c, deps.env);
    const label = readLabel(c.req.header(LABEL_HEADER));
    const actor: RequestActor = { ...auth.actor, label, recheck: () => void identify() };
    checkAccess(actor, access);
    c.set("actor", actor);
    await next();
  };
}

function readLabel(raw: string | undefined): string | null {
  if (raw === undefined || raw.trim() === "") return null;
  const r = ActorLabel.safeParse(raw);
  if (!r.success)
    throw invalid(
      `Header ${LABEL_HEADER}: ${r.error.issues[0]?.message ?? "invalid"} (one line, 60 characters at most).`,
    );
  return r.data;
}

function bearer(header: string | undefined): string | null {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  return m?.[1] ?? null;
}

/** Constant-time comparison of two secrets of any length. */
export function sameSecret(a: string, b: string): boolean {
  return sameBytes(Buffer.from(a), Buffer.from(b));
}

/** The agent actor behind the development token, created on its first use. */
function devActor(db: Db): { id: number; kind: ActorKind; name: string } {
  const row = db.get<{ id: number }>(
    "SELECT id FROM actors WHERE kind = 'agent' AND name = ? AND disabled_at IS NULL",
    DEV_ACTOR_NAME,
  );
  const id =
    row?.id ??
    db.run(
      "INSERT INTO actors (kind, name, created_at) VALUES ('agent', ?, ?)",
      DEV_ACTOR_NAME,
      Date.now(),
    ).lastId;
  return { id, kind: "agent", name: DEV_ACTOR_NAME };
}
