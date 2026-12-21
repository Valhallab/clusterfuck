import type { SessionInfo, SessionMethod } from "#shared/auth.ts";
import { iso } from "../core/base.ts";
import type { Db } from "../db/db.ts";
import { DURATIONS } from "./config.ts";
import { randomToken, sameBytes, sha256 } from "./secrets.ts";

/** A complete session (password + second factor, passkey, or enrollment). */
export type SessionRow = {
  id: number;
  account_id: number;
  method: SessionMethod;
  created_at: number;
  authenticated_at: number;
  last_seen_at: number;
  expires_at: number;
};

/** A session with the account and actor behind it. */
export type LiveSession = SessionRow & { actor_id: number; actor_name: string };

export type ClientMeta = { ip: string | null; userAgent: string | null };

const COLUMNS =
  "s.id, s.account_id, s.method, s.created_at, s.authenticated_at, s.last_seen_at, s.expires_at";

const FIND = `SELECT ${COLUMNS}, s.token_hash, a.actor_id, ac.name AS actor_name
  FROM sessions s JOIN accounts a ON a.id = s.account_id JOIN actors ac ON ac.id = a.actor_id
  WHERE s.token_hash = ? AND ac.disabled_at IS NULL`;

const expiry = (createdAt: number, now: number) =>
  Math.min(now + DURATIONS.sessionIdle, createdAt + DURATIONS.sessionMax);

/** Opens a session; returns the cookie value (shown once, stored hashed). */
export function createSession(
  db: Db,
  accountId: number,
  method: SessionMethod,
  meta: ClientMeta,
  now = Date.now(),
): string {
  const token = randomToken();
  db.run("DELETE FROM sessions WHERE account_id = ? AND expires_at <= ?", accountId, now);
  db.run(
    `INSERT INTO sessions (account_id, token_hash, method, created_at, authenticated_at, last_seen_at,
       expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    accountId,
    sha256(token),
    method,
    now,
    now,
    now,
    expiry(now, now),
    meta.userAgent,
    meta.ip,
  );
  return token;
}

/**
 * The live session behind a cookie value, or null (unknown, expired, disabled actor).
 * Slides the idle expiry, writing at most once a minute.
 */
export function findSession(db: Db, token: string, now = Date.now()): LiveSession | null {
  const hash = sha256(token);
  const row = db.get<LiveSession & { token_hash: Uint8Array }>(FIND, hash);
  if (!row || !sameBytes(row.token_hash, hash)) return null;
  const { token_hash: _, ...session } = row;
  if (session.expires_at <= now) {
    db.run("DELETE FROM sessions WHERE id = ?", session.id);
    return null;
  }
  if (now - session.last_seen_at >= DURATIONS.touch) {
    session.last_seen_at = now;
    session.expires_at = expiry(session.created_at, now);
    db.run(
      "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?",
      now,
      session.expires_at,
      session.id,
    );
  }
  return session;
}

/** Closes one session of the account; false when it has no such session. */
export const deleteSession = (db: Db, accountId: number, id: number): boolean =>
  db.run("DELETE FROM sessions WHERE id = ? AND account_id = ?", id, accountId).changes === 1;

/** Closes the session behind a cookie value, whatever its state. */
export const deleteSessionByToken = (db: Db, token: string): void => {
  db.run("DELETE FROM sessions WHERE token_hash = ?", sha256(token));
};

/** Marks a fresh full authentication inside the session (confirmation). */
export const markAuthenticated = (db: Db, id: number, now = Date.now()): void => {
  db.run("UPDATE sessions SET authenticated_at = ? WHERE id = ?", now, id);
};

export const reauthUntil = (s: Pick<SessionRow, "authenticated_at">): number =>
  s.authenticated_at + DURATIONS.recentAuth;

export const isRecent = (s: Pick<SessionRow, "authenticated_at">, now = Date.now()): boolean =>
  now < reauthUntil(s);

export function listSessions(
  db: Db,
  accountId: number,
  currentId: number,
  now = Date.now(),
): SessionInfo[] {
  return db
    .all<SessionRow & { user_agent: string | null; ip: string | null }>(
      `SELECT ${COLUMNS}, s.user_agent, s.ip FROM sessions s
       WHERE s.account_id = ? AND s.expires_at > ? ORDER BY s.last_seen_at DESC`,
      accountId,
      now,
    )
    .map((r) => ({
      id: r.id,
      current: r.id === currentId,
      method: r.method,
      createdAt: iso(r.created_at),
      lastSeenAt: iso(r.last_seen_at),
      expiresAt: iso(r.expires_at),
      userAgent: r.user_agent,
      ip: r.ip,
    }));
}

/** Closes every session of the account but `keepId`; returns how many. */
export function closeOtherSessions(db: Db, accountId: number, keepId: number | null): number {
  return db.run("DELETE FROM sessions WHERE account_id = ? AND id IS NOT ?", accountId, keepId)
    .changes;
}
