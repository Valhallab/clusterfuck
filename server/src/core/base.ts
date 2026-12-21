import type { ActivityKind } from "#shared/activity.ts";
import type { Comment } from "#shared/comments.ts";
import type { ActorKind, ActorRef, TicketRef, TicketState } from "#shared/common.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import { forbidden, invalid, notFound } from "./errors.ts";

/** Milliseconds -> ISO 8601 UTC, keeping null. */
export function iso(ms: number): string;
export function iso(ms: number | null): string | null;
export function iso(ms: number | null): string | null {
  return ms === null ? null : new Date(ms).toISOString();
}

export function actorRef(id: number, kind: string, name: string): ActorRef {
  return { id, kind: kind as ActorKind, name };
}

/** JSON array parameter, used with `IN (SELECT value FROM json_each(?))`. */
export const jsonList = (values: readonly (string | number)[]): string => JSON.stringify(values);

/** What an actor may see, or a narrower choice of spaces. */
export type Scope = Pick<Actor, "spaces">;

/**
 * The actor's scope, kept to the spaces a filter asks for. A space it cannot see is dropped, like
 * one that does not exist: otherwise a filter would tell which visible projects also cover it.
 */
export function narrow(actor: Actor, spaces: readonly string[] | undefined): Scope {
  return spaces ? { spaces: spaces.filter((s) => canSee(actor, s)) } : actor;
}

/** A piece of SQL and its positional parameters. */
export type Sql = { sql: string; params: Param[] };

/**
 * SQL condition restricting `column` (a space key) to the actor's spaces, plus its parameters.
 * Always returns a condition so callers can AND it unconditionally.
 */
export function spaceScope(of: Scope, column: string): Sql {
  if (of.spaces === "all") return { sql: "1", params: [] };
  return { sql: `${column} IN (SELECT value FROM json_each(?))`, params: [jsonList(of.spaces)] };
}

/**
 * SQL condition: the actor sees the project whose id is `column`, because it sees its main space
 * or another space it covers. The one rule for a project's visibility: a ticket, a list or an
 * activity row names a project (or one of its milestones) only under this condition, since a
 * ticket may stay in a project that no longer covers its space.
 */
export function projectScope(of: Scope, column: string): Sql {
  if (of.spaces === "all") return { sql: "1", params: [] };
  const scope = spaceScope(of, "s.key");
  return {
    sql: `${column} IN (
      SELECT c.project_id FROM (
        SELECT id AS project_id, space_id FROM projects
        UNION ALL SELECT project_id, space_id FROM project_spaces
      ) c JOIN spaces s ON s.id = c.space_id WHERE ${scope.sql})`,
    params: scope.params,
  };
}

export function canSee(actor: Actor, spaceKey: string): boolean {
  return actor.spaces === "all" || actor.spaces.includes(spaceKey);
}

/**
 * Every write passes here, inside its transaction: nothing can revoke the credential between this
 * check and the write.
 */
export function assertWrite(actor: Actor): void {
  if (!actor.canWrite)
    throw forbidden("This actor is read-only: writing needs a token with write access.");
  actor.recheck?.();
}

/** Write access to one space. Creating in a space the actor cannot see is `forbidden`. */
export function assertWriteSpace(actor: Actor, spaceKey: string): void {
  assertWrite(actor);
  if (!canSee(actor, spaceKey))
    throw forbidden(`No access to space ${spaceKey}: use a token allowed on ${spaceKey}.`);
}

/** Labels and spaces are global: changing them needs access to every space. */
export function assertAllSpaces(actor: Actor): void {
  assertWrite(actor);
  if (actor.spaces !== "all")
    throw forbidden("This change affects every space: it needs a token allowed on all spaces.");
}

export type SpaceRow = { id: number; key: string; name: string; last_number: number };

/** A space the actor can see; `not_found` otherwise (existence is not disclosed). */
export function getSpace(db: Db, actor: Actor, key: string): SpaceRow {
  const row = db.get<SpaceRow>("SELECT id, key, name, last_number FROM spaces WHERE key = ?", key);
  if (!row || !canSee(actor, row.key)) throw notFound(`Space ${key}`);
  return row;
}

export type TicketCore = {
  id: number;
  key: string;
  space_key: string;
  space_id: number;
  title: string;
  description: string;
  agent_notes: string;
  state: TicketState;
  priority: string;
  project_id: number | null;
  milestone_id: number | null;
  parent_id: number | null;
  assignee_id: number | null;
  git_branch: string | null;
  due_date: string | null;
  started_at: number | null;
  completed_at: number | null;
  canceled_at: number | null;
  archived_at: number | null;
};

const TICKET_CORE_SQL = `
  SELECT t.id, s.key || '-' || t.number AS key, s.key AS space_key, t.space_id, t.title,
    t.description, t.agent_notes, t.state, t.priority, t.project_id, t.milestone_id, t.parent_id,
    t.assignee_id, t.git_branch, t.due_date, t.started_at, t.completed_at, t.canceled_at,
    t.archived_at
  FROM tickets t JOIN spaces s ON s.id = t.space_id`;

/** Splits NV-41 into its space key and number. Input must already be validated. */
export function splitKey(key: string): { space: string; number: number } {
  const i = key.lastIndexOf("-");
  return { space: key.slice(0, i), number: Number(key.slice(i + 1)) };
}

/** A ticket the actor can see, by identifier; `not_found` otherwise. */
export function getTicketCore(db: Db, actor: Actor, key: string): TicketCore {
  const { space, number } = splitKey(key);
  const row = db.get<TicketCore>(
    `${TICKET_CORE_SQL} WHERE s.key = ? AND t.number = ?`,
    space,
    number,
  );
  if (!row || !canSee(actor, row.space_key)) throw notFound(`Ticket ${key}`);
  return row;
}

export function getTicketCoreById(db: Db, id: number): TicketCore {
  const row = db.get<TicketCore>(`${TICKET_CORE_SQL} WHERE t.id = ?`, id);
  if (!row) throw notFound(`Ticket #${id}`);
  return row;
}

export function ticketRef(row: { key: string; title: string; state: string }): TicketRef {
  return { key: row.key, title: row.title, state: row.state as TicketState };
}

/** An active actor by id (assignee checks). */
export function getActiveActor(db: Db, id: number): { id: number; name: string } {
  const row = db.get<{ id: number; name: string; disabled_at: number | null }>(
    "SELECT id, name, disabled_at FROM actors WHERE id = ?",
    id,
  );
  if (!row) throw notFound(`Actor ${id}`);
  if (row.disabled_at !== null) throw invalid(`Actor ${id} is disabled: pick an active actor.`);
  return row;
}

type CommentRow = {
  id: number;
  body: string;
  actor_id: number;
  actor_label: string | null;
  created_at: number;
  updated_at: number;
  a_kind: string;
  a_name: string;
};

/** Columns read by `toComment`; alias the comment `c` and its author `a`. */
export const COMMENT_COLUMNS = `c.id, c.body, c.actor_id, c.actor_label, c.created_at, c.updated_at,
  a.kind AS a_kind, a.name AS a_name`;

export function toComment(r: CommentRow): Comment {
  return {
    id: r.id,
    body: r.body,
    author: actorRef(r.actor_id, r.a_kind, r.a_name),
    authorLabel: r.actor_label,
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

/** The comments of one ticket or project, oldest first. */
export function listComments(db: Db, of: "ticket_id" | "project_id", id: number): Comment[] {
  return db
    .all<CommentRow>(
      `SELECT ${COMMENT_COLUMNS} FROM comments c JOIN actors a ON a.id = c.actor_id
       WHERE c.${of} = ? ORDER BY c.created_at, c.id`,
      id,
    )
    .map(toComment);
}

export type ActivityEntry = {
  ticketId?: number | null;
  /**
   * The project, for a row of its own. On a ticket's `milestone` row, the project of the
   * milestones it names: it decides who may read them (one row per project, never none).
   */
  projectId?: number | null;
  kind: ActivityKind;
  old?: string | null;
  new?: string | null;
  at?: number;
  importKey?: string;
};

/** Appends one activity row for the actor. Call inside the write's transaction. */
export function logActivity(db: Db, actor: Pick<Actor, "id" | "label">, e: ActivityEntry): void {
  db.run(
    `INSERT INTO activity (ticket_id, project_id, actor_id, actor_label, at, kind, old_value, new_value, import_key)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.ticketId ?? null,
    e.projectId ?? null,
    actor.id,
    actor.label,
    e.at ?? Date.now(),
    e.kind,
    e.old ?? null,
    e.new ?? null,
    e.importKey ?? null,
  );
}

/** Opaque keyset cursor: base64url of a JSON array. */
export function encodeCursor(values: readonly (string | number | null)[]): string {
  return Buffer.from(JSON.stringify(values)).toString("base64url");
}

export function decodeCursor(cursor: string, length: number): (string | number | null)[] {
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (
      Array.isArray(v) &&
      v.length === length &&
      v.every((x) => x === null || typeof x === "string" || typeof x === "number")
    )
      return v;
  } catch {
    // fall through
  }
  throw invalid("cursor: not a cursor returned by this list; drop it to start from the first page");
}
