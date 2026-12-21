import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { getConnInfo } from "@hono/node-server/conninfo";
import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { z } from "zod";
import type { AuthEventKind, SessionMethod, SignedIn } from "#shared/auth.ts";
import type { Deps } from "../../app.ts";
import { type AccountRow, accountById, readPreferences } from "../../auth/accounts.ts";
import { cookieSession } from "../../auth/actor.ts";
import { type AuthConfig, DURATIONS, MINUTE } from "../../auth/config.ts";
import { authError } from "../../auth/errors.ts";
import { logEvent } from "../../auth/events.ts";
import { Expiring } from "../../auth/expiring.ts";
import { addressKey, Backoff, Window } from "../../auth/limits.ts";
import { dummyHash, verifyPassword } from "../../auth/password.ts";
import { randomToken, sameBytes, sha256 } from "../../auth/secrets.ts";
import {
  createSession,
  deleteSession,
  deleteSessionByToken,
  isRecent,
  type LiveSession,
  reauthUntil,
} from "../../auth/sessions.ts";
import { claimedChallenge } from "../../auth/webauthn.ts";
import { iso } from "../../core/base.ts";
import { parse } from "../../core/errors.ts";

/** A login whose password was right, waiting for its second factor. */
type PendingLogin = { accountId: number; passwordHash: string; failures: number };

/** A WebAuthn challenge handed out, keyed by its value, bound to what asked for it. */
export type Challenge =
  | { purpose: "login" }
  | { purpose: "confirm"; sessionId: number }
  | { purpose: "register"; sessionId: number };

/** An enrollment between `start` and `finish`, keyed by link id. */
export type EnrollFlow = {
  email: string;
  name: string;
  userId: Buffer;
  challenge: string;
  totpSecret: Buffer;
};

const MAX_PENDING_FAILURES = 5;

/** Per-process access state: short-lived flows and rate limits (one container, one process). */
export type AuthState = ReturnType<typeof createAuthState>;

export function createAuthState() {
  const backoff = { baseMs: 1_000, maxMs: 15 * MINUTE, forgetMs: 60 * MINUTE };
  return {
    pending: new Expiring<PendingLogin>(1_000, DURATIONS.pendingLogin),
    challenges: new Expiring<Challenge>(10_000, DURATIONS.challenge),
    enrollments: new Expiring<EnrollFlow>(100, DURATIONS.enrollmentFlow),
    totpSetups: new Expiring<Buffer>(100, DURATIONS.totpSetup),
    /** Failed passwords, codes, passkeys and links, per client address. */
    byIp: new Backoff({ ...backoff, free: 10 }),
    /**
     * Failed passwords and codes, per e-mail typed, account or known device. Room for every key
     * there can be (see emailKey), so that a blocked one is never dropped.
     */
    byAccount: new Backoff({ ...backoff, free: 5, maxKeys: 100_000 }),
    /** Requests that create server state without credentials (challenges, enrollment starts). */
    opening: new Window({ limit: 30, windowMs: MINUTE }),
  };
}

/** What a route works with: dependencies, access configuration and state, the request. */
export type AuthCtx = Deps & {
  cfg: AuthConfig;
  state: AuthState;
  c: Context;
  /** Client address, as journaled. */
  ip: string;
  /** What the per-address limits count (see addressKey). */
  ipKey: string;
};

export function authCtx(deps: Deps, cfg: AuthConfig, state: AuthState, c: Context): AuthCtx {
  const ip = clientIp(c, cfg);
  return { ...deps, cfg, state, c, ip, ipKey: addressKey(ip) };
}

/**
 * Client address: the configured proxy header when set (CLIENT_IP_HEADER), else the socket's.
 * Nothing in the request is trusted unless the configuration says so. In a list, only the last
 * address was added by our own proxy: the ones before it are whatever the client sent.
 */
function clientIp(c: Context, cfg: AuthConfig): string {
  if (cfg.clientIpHeader) {
    const v = c.req.header(cfg.clientIpHeader)?.split(",").at(-1)?.trim();
    if (v && isIP(v)) return v;
  }
  try {
    return getConnInfo(c).remote.address ?? "unknown";
  } catch {
    return "unknown";
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping control characters is the point
const CONTROL = /[\u0000-\u001f\u007f]/g;

/** Appends to the access journal, with the client address. */
export const log = (x: AuthCtx, kind: AuthEventKind, accountId: number | null, detail?: string) =>
  logEvent(x.db, kind, accountId, x.ip, detail ?? null);

const json = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined);

/** Parses the JSON body with a shared schema (400 `invalid` naming each field). */
export async function body<S extends z.ZodType>(c: Context, schema: S): Promise<z.output<S>> {
  return parse(schema, await json(c));
}

// ---- Rate limits ----

/** Refuses (429) while the client address, or `key` (e-mail, account or known device), is backing off. */
export function checkLimits(x: AuthCtx, key?: string): void {
  const wait = Math.max(x.state.byIp.wait(x.ipKey), key ? x.state.byAccount.wait(key) : 0);
  if (wait > 0) throw authError.rateLimited(wait);
}

type FailedEvent = { kind: AuthEventKind; accountId: number | null; detail?: string };

/**
 * A credential check failed: counts it against the client address (and `key`), journals it when
 * `event` is given, and returns the error to throw.
 */
export function failed<E>(x: AuthCtx, error: E, key?: string, event?: FailedEvent): E {
  x.state.byIp.fail(x.ipKey);
  if (key) x.state.byAccount.fail(key);
  if (event) log(x, event.kind, event.accountId, event.detail);
  return error;
}

/** A credential check succeeded: `key` starts afresh. */
export function resetLimits(x: AuthCtx, key: string): void {
  x.state.byAccount.reset(key);
}

/**
 * Checks the account's password under the limits of the client address and `key`, and returns the
 * account; a wrong password is journaled and throws. No account (unknown e-mail) costs the same
 * work, against a dummy hash, and gives the same answer.
 */
export async function checkPassword(
  x: AuthCtx,
  key: string,
  password: string,
  account: AccountRow | undefined,
  kind: AuthEventKind,
  detail = "password",
): Promise<AccountRow> {
  checkLimits(x, key);
  const release = [x.state.byIp.hold(x.ipKey), x.state.byAccount.hold(key)];
  try {
    const ok = await verifyPassword(password, account?.password_hash ?? (await dummyHash()));
    if (account && ok) return account;
    throw failed(x, authError.credentials(), key, {
      kind,
      accountId: account?.id ?? null,
      detail,
    });
  } finally {
    for (const r of release) r();
  }
}

/** Counts a request that creates server state without credentials. */
export function checkOpening(x: AuthCtx): void {
  const wait = x.state.opening.hit(x.ipKey);
  if (wait > 0) throw authError.rateLimited(wait);
}

export const accountKey = (id: number) => `account:${id}`;

/**
 * E-mails share 65,536 counters, picked by a keyed hash. The table then never fills up: trying many
 * e-mails cannot free one that is blocked. Known e-mails get no counter of their own, which would
 * tell them apart once the shared ones are blocked. Keeping every counter blocked would
 * take some 70 password checks per second without pause.
 */
export const emailKey = (cfg: AuthConfig, email: string): string =>
  `email:${keyedHash(cfg, `email:${email}`).readUInt16BE(0)}`;

const keyedHash = (cfg: AuthConfig, text: string): Buffer =>
  createHmac("sha256", cfg.deviceKey).update(text).digest();

// ---- WebAuthn challenges ----

/**
 * The challenge a WebAuthn response answers. Taken before any await (a challenge answers one
 * request, even two concurrent ones), then checked against what asked for it.
 */
export function takeChallenge(
  x: AuthCtx,
  response: { response: { clientDataJSON: string } },
  accept: (ch: Challenge) => boolean,
): string {
  const challenge = claimedChallenge(response);
  const ch = challenge ? x.state.challenges.take(challenge) : undefined;
  if (!challenge || !ch || !accept(ch))
    throw authError.passkey("This passkey request is unknown or expired: start again.");
  return challenge;
}

// ---- Known devices (lockout protection) ----

const deviceMac = (cfg: AuthConfig, accountId: number, nonce: string) =>
  keyedHash(cfg, `${accountId}:${nonce}`);

/**
 * Key that limits password attempts for this e-mail. A browser that already completed a sign-in
 * on this account carries a signed "known device" cookie and gets its own key: someone failing
 * on purpose with the owner's e-mail cannot lock the owner's browsers out. Not a credential.
 */
export function passwordKey(x: AuthCtx, email: string, accountId: number | null): string {
  const value = getCookie(x.c, x.cfg.deviceCookie);
  const [nonce, mac] = value?.split(".") ?? [];
  if (accountId !== null && nonce && mac && nonce.length <= 40) {
    if (sameBytes(Buffer.from(mac, "base64url"), deviceMac(x.cfg, accountId, nonce)))
      return `device:${nonce}`;
  }
  return emailKey(x.cfg, email);
}

function rememberDevice(x: AuthCtx, accountId: number): void {
  const nonce = randomToken(16);
  const mac = deviceMac(x.cfg, accountId, nonce).toString("base64url");
  setCookie(
    x.c,
    x.cfg.deviceCookie,
    `${nonce}.${mac}`,
    cookieOptions(x.cfg, DURATIONS.knownDevice),
  );
}

// ---- Cookies and sessions ----

const cookieOptions = (cfg: AuthConfig, maxAgeMs: number) =>
  ({
    path: "/",
    httpOnly: true,
    secure: cfg.secure,
    sameSite: "Lax",
    maxAge: Math.floor(maxAgeMs / 1000),
  }) as const;

const clearCookie = (x: AuthCtx, name: string) => deleteCookie(x.c, name, cookieOptions(x.cfg, 0));

/** The complete session of this browser, if any. */
export const currentSession = (x: AuthCtx): LiveSession | null => cookieSession(x.c, x.db, x.env);

export function openPending(x: AuthCtx, account: AccountRow): void {
  const token = randomToken();
  x.state.pending.set(pendingKey(token), {
    accountId: account.id,
    passwordHash: account.password_hash,
    failures: 0,
  });
  setCookie(x.c, x.cfg.pendingCookie, token, cookieOptions(x.cfg, DURATIONS.pendingLogin));
}

const pendingKey = (token: string) => sha256(token).toString("hex");

/**
 * The login of this browser waiting for its second factor, if any. A password changed since then
 * ends it: what it proved no longer holds.
 */
export function currentPending(x: AuthCtx): { login: PendingLogin; account: AccountRow } | null {
  const token = getCookie(x.c, x.cfg.pendingCookie);
  if (!token || token.length > 100) return null;
  const login = x.state.pending.get(pendingKey(token));
  const account = login && accountById(x.db, login.accountId);
  if (!account || account.password_hash !== login.passwordHash) return null;
  return { login, account };
}

/** Forgets the waiting login of this browser, if any. */
function dropPending(x: AuthCtx): void {
  const token = getCookie(x.c, x.cfg.pendingCookie);
  if (token === undefined) return;
  x.state.pending.delete(pendingKey(token));
  clearCookie(x, x.cfg.pendingCookie);
}

/** A wrong second factor: after a few, the waiting login is dropped (password again). */
export function pendingFailed(x: AuthCtx, login: PendingLogin): void {
  login.failures++;
  if (login.failures >= MAX_PENDING_FAILURES) dropPending(x);
}

export function signedIn(account: AccountRow, session: { authenticated_at: number }): SignedIn {
  return {
    state: "signed_in",
    account: { actorId: account.actor_id, email: account.email, name: account.name },
    reauthUntil: iso(reauthUntil(session)),
    preferences: readPreferences(account),
  };
}

/**
 * Opens a complete session after a full authentication. It replaces the session this browser
 * had (new token: no fixation) and ends any login waiting for a second factor.
 */
export function startSession(x: AuthCtx, account: AccountRow, method: SessionMethod): SignedIn {
  const before = getCookie(x.c, x.cfg.sessionCookie);
  if (before) deleteSessionByToken(x.db, before);
  dropPending(x);
  const userAgent = x.c.req.header("user-agent")?.replace(CONTROL, "").slice(0, 200) || null;
  const token = createSession(x.db, account.id, method, { ip: x.ip, userAgent });
  setCookie(x.c, x.cfg.sessionCookie, token, cookieOptions(x.cfg, DURATIONS.sessionMax));
  rememberDevice(x, account.id);
  log(x, "signed_in", account.id, method);
  return signedIn(account, { authenticated_at: Date.now() });
}

export function endSession(x: AuthCtx): void {
  const s = currentSession(x);
  if (s) {
    deleteSession(x.db, s.account_id, s.id);
    log(x, "signed_out", s.account_id);
  }
  clearCookie(x, x.cfg.sessionCookie);
}

export const clearSessionCookie = (x: AuthCtx) => clearCookie(x, x.cfg.sessionCookie);

export type Owner = { session: LiveSession; account: AccountRow };

/**
 * The owner's own session, for account routes: a complete session cookie, never a bearer token
 * (agents cannot manage the account). The origin was checked for every write under /auth.
 */
export function owner(x: AuthCtx): Owner {
  if (x.c.req.header("authorization") !== undefined) throw authError.ownerOnly();
  const session = currentSession(x);
  const account = session && accountById(x.db, session.account_id);
  if (!session || !account) throw authError.unauthorized();
  return { session, account };
}

/** Owner session that authenticated recently (sensitive actions). */
export function recentOwner(x: AuthCtx): Owner {
  const o = owner(x);
  if (!isRecent(o.session)) throw authError.reauth();
  return o;
}

type OwnerGuard = (x: AuthCtx) => Owner;

/**
 * The body of an account route and who sent it. `guard` (`owner` or `recentOwner`) runs before
 * the body is read, and again after: the body may come long after the headers, once the session is
 * closed or its authentication too old. Nothing sent is looked at before that.
 */
export async function ownerBody<S extends z.ZodType>(
  x: AuthCtx,
  guard: OwnerGuard,
  schema: S,
): Promise<Owner & { input: z.output<S> }> {
  guard(x);
  const sent = await json(x.c);
  return { ...guard(x), input: parse(schema, sent) };
}

/**
 * A change to the account. `guard` reads the session again in the transaction of the change: it
 * may have been closed while the route was checking a password or a passkey. What it refuses
 * changes nothing. An error undoes the journal too: journal a failure outside.
 */
export const changeAs = <T>(x: AuthCtx, guard: OwnerGuard, change: (o: Owner) => T): T =>
  x.db.tx(() => change(guard(x)));
