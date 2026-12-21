import type { AuthEvent, AuthEventKind } from "#shared/auth.ts";
import { decodeCursor, encodeCursor, iso } from "../core/base.ts";
import type { Db } from "../db/db.ts";

/**
 * Rows kept in the access journal (failed attempts must not grow the database forever). Attempts
 * that name no account are capped apart: a flood of them never pushes the account's history out.
 */
const KEEP = [
  { rows: "account_id IS NOT NULL", max: 10_000 },
  { rows: "account_id IS NULL", max: 1_000 },
];

/** Appends to the access journal. `detail` is never a secret: a passkey or token name, a method. */
export function logEvent(
  db: Db,
  kind: AuthEventKind,
  accountId: number | null,
  ip: string | null,
  detail: string | null = null,
): void {
  const { lastId } = db.run(
    "INSERT INTO auth_events (at, kind, account_id, ip, detail) VALUES (?, ?, ?, ?, ?)",
    Date.now(),
    kind,
    accountId,
    ip,
    detail === null ? null : detail.slice(0, 200),
  );
  if (lastId % 100 !== 0) return;
  for (const { rows, max } of KEEP)
    db.run(
      `DELETE FROM auth_events WHERE ${rows} AND id <=
         (SELECT id FROM auth_events WHERE ${rows} ORDER BY id DESC LIMIT 1 OFFSET ?)`,
      max,
    );
}

/** The account's journal, newest first, with attempts that named no known account. */
export function listEvents(
  db: Db,
  accountId: number,
  q: { limit: number; cursor?: string | undefined },
): { events: AuthEvent[]; nextCursor: string | null } {
  const before = q.cursor ? (decodeCursor(q.cursor, 1)[0] as number) : Number.MAX_SAFE_INTEGER;
  const rows = db.all<{
    id: number;
    at: number;
    kind: string;
    detail: string | null;
    ip: string | null;
  }>(
    `SELECT id, at, kind, detail, ip FROM auth_events
     WHERE (account_id = ? OR account_id IS NULL) AND id < ?
     ORDER BY id DESC LIMIT ?`,
    accountId,
    before,
    q.limit + 1,
  );
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    events: page.map((r) => ({ ...r, at: iso(r.at), kind: r.kind as AuthEventKind })),
    nextCursor: rows.length > q.limit && last ? encodeCursor([last.id]) : null,
  };
}
