import type { z } from "zod";
import type { CreateTokenInput, TokenInfo } from "#shared/auth.ts";
import { createActor, disableActor } from "../core/actors.ts";
import { iso, jsonList } from "../core/base.ts";
import { invalid, notFound } from "../core/errors.ts";
import type { Db } from "../db/db.ts";
import type { Identity } from "./actor.ts";
import { DURATIONS } from "./config.ts";
import { authError } from "./errors.ts";
import { randomToken, sameBytes, sha256 } from "./secrets.ts";

/** Readable prefix: agent tokens are easy to spot (and to scrub) in a log. */
export const TOKEN_PREFIX = "cf_";
/** Characters of the token kept in clear to tell tokens apart in the list. */
const SHOWN = TOKEN_PREFIX.length + 5;

type TokenRow = {
  id: number;
  name: string;
  prefix: string;
  can_write: number;
  spaces: string | null;
  created_at: number;
  last_used_at: number | null;
  revoked_at: number | null;
};

/** Spaces are stored as a JSON array, or NULL for every space. */
const scope = (spaces: string | null): "all" | string[] =>
  spaces === null ? "all" : (JSON.parse(spaces) as string[]);

const toInfo = (r: TokenRow): TokenInfo => ({
  id: r.id,
  name: r.name,
  prefix: r.prefix,
  canWrite: r.can_write === 1,
  spaces: scope(r.spaces),
  createdAt: iso(r.created_at),
  lastUsedAt: iso(r.last_used_at),
  revokedAt: iso(r.revoked_at),
});

const SELECT = `SELECT t.id, a.name, t.prefix, t.can_write, t.spaces, t.created_at, t.last_used_at,
  t.revoked_at FROM agent_tokens t JOIN actors a ON a.id = t.actor_id`;

const tokenById = (db: Db, id: number): TokenInfo =>
  toInfo(db.one<TokenRow>(`${SELECT} WHERE t.id = ?`, id));

export function listTokens(db: Db): TokenInfo[] {
  return db
    .all<TokenRow>(`${SELECT} ORDER BY t.revoked_at IS NOT NULL, t.created_at DESC`)
    .map(toInfo);
}

/** Creates a token and its agent actor. The secret is returned here only, and stored hashed. */
export function createToken(
  db: Db,
  accountId: number,
  t: z.output<typeof CreateTokenInput>,
): { token: TokenInfo; secret: string } {
  const secret = TOKEN_PREFIX + randomToken(32);
  return db.tx(() => {
    if (
      db.get(
        `SELECT 1 FROM agent_tokens t JOIN actors a ON a.id = t.actor_id
         WHERE t.revoked_at IS NULL AND a.name = ? COLLATE NOCASE`,
        t.name,
      )
    )
      throw authError.nameTaken(t.name);
    if (t.spaces !== "all") {
      const known = new Set(
        db
          .all<{ key: string }>(
            "SELECT key FROM spaces WHERE key IN (SELECT value FROM json_each(?))",
            jsonList(t.spaces),
          )
          .map((r) => r.key),
      );
      const unknown = t.spaces.filter((k) => !known.has(k));
      if (unknown.length) throw invalid(`spaces: unknown space ${unknown.join(", ")}`);
    }
    const actor = createActor(db, { kind: "agent", name: t.name });
    const { lastId } = db.run(
      `INSERT INTO agent_tokens (actor_id, token_hash, prefix, can_write, spaces, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      actor.id,
      sha256(secret),
      secret.slice(0, SHOWN),
      t.canWrite ? 1 : 0,
      t.spaces === "all" ? null : jsonList(t.spaces),
      accountId,
      Date.now(),
    );
    return { token: tokenById(db, lastId), secret };
  });
}

/** Revokes a token: refused from the next request on; its actor is disabled, its history kept. */
export function revokeToken(db: Db, id: number): TokenInfo {
  return db.tx(() => {
    const row = db.get<{ actor_id: number }>(
      "SELECT actor_id FROM agent_tokens WHERE id = ? AND revoked_at IS NULL",
      id,
    );
    if (!row) throw notFound(`Active token ${id}`);
    db.run("UPDATE agent_tokens SET revoked_at = ? WHERE id = ?", Date.now(), id);
    disableActor(db, row.actor_id);
    return tokenById(db, id);
  });
}

/**
 * The agent behind a bearer token, or null (unknown, revoked, disabled actor).
 * Notes the last use at most once a minute.
 */
export function tokenActor(db: Db, secret: string, now = Date.now()): Identity | null {
  if (!secret.startsWith(TOKEN_PREFIX) || secret.length > 100) return null;
  const hash = sha256(secret);
  const row = db.get<{
    id: number;
    token_hash: Uint8Array;
    can_write: number;
    spaces: string | null;
    last_used_at: number | null;
    actor_id: number;
    name: string;
  }>(
    `SELECT t.id, t.token_hash, t.can_write, t.spaces, t.last_used_at, a.id AS actor_id, a.name
     FROM agent_tokens t JOIN actors a ON a.id = t.actor_id
     WHERE t.token_hash = ? AND t.revoked_at IS NULL AND a.disabled_at IS NULL`,
    hash,
  );
  if (!row || !sameBytes(row.token_hash, hash)) return null;
  if (row.last_used_at === null || now - row.last_used_at >= DURATIONS.touch)
    db.run("UPDATE agent_tokens SET last_used_at = ? WHERE id = ?", now, row.id);
  return {
    id: row.actor_id,
    kind: "agent",
    name: row.name,
    canWrite: row.can_write === 1,
    spaces: scope(row.spaces),
  };
}
