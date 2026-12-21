import {
  ACTIVITY_KINDS,
  type Activity,
  type ActivityKind,
  type ActivityPage,
  ActivityQuery,
} from "#shared/activity.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import {
  actorRef,
  decodeCursor,
  encodeCursor,
  getTicketCore,
  iso,
  narrow,
  projectScope,
  type Scope,
  type Sql,
  spaceScope,
} from "./base.ts";
import { parse } from "./errors.ts";
import { findProject } from "./projects.ts";

type ActivityRow = {
  id: number;
  ticket: string | null;
  project: string | null;
  actor_label: string | null;
  at: number;
  kind: string;
  old: string | null;
  new: string | null;
  a_id: number;
  a_kind: string;
  a_name: string;
};

type Named = "ticket" | "project" | "milestone" | "spaces";

/** What the values of each kind name, among the things an actor may not see. */
const NAMES = {
  parent: "ticket",
  link_added: "ticket",
  link_removed: "ticket",
  project: "project",
  milestone: "milestone",
  project_updated: "spaces",
  created: null,
  state: null,
  priority: null,
  assignee: null,
  title: null,
  description: null,
  agent_notes: null,
  due_date: null,
  git_branch: null,
  archived: null,
  label_added: null,
  label_removed: null,
  attachment_added: null,
  attachment_removed: null,
  comment: null,
  request_opened: null,
  request_answered: null,
  request_withdrawn: null,
  project_created: null,
} satisfies Record<ActivityKind, Named | null>;

const naming = (what: Named) =>
  `v.kind IN (${ACTIVITY_KINDS.filter((k) => NAMES[k] === what).map((k) => `'${k}'`)})`;

/**
 * A value as the actor may read it. What names something hidden reads as null: a ticket ("NV-3",
 * "blocks NV-3"), a project, a milestone (its project is the row's own; a row without one hides
 * it). Hidden spaces are left out of a project's list ("spaces LAB,NV").
 */
const readable = (value: string) => `CASE
    WHEN ${naming("ticket")}
      THEN (SELECT ${value} FROM own WHERE ' ' || ${value} GLOB '* ' || key || '-*')
    WHEN ${naming("project")} THEN (SELECT key FROM seen WHERE key = ${value})
    WHEN ${naming("milestone")} THEN (SELECT ${value} FROM seen WHERE id = v.project_id)
    WHEN ${naming("spaces")} AND ${value} LIKE 'spaces %'
      THEN 'spaces ' || coalesce((SELECT group_concat(key, ',' ORDER BY key) FROM own
        WHERE instr(',' || substr(${value}, 8) || ',', ',' || key || ',')), 'none')
    ELSE ${value} END`;

/** The activity rows, with the values (`old`, `new`) the actor may read. */
function activitySql(actor: Actor): Sql {
  const read = actor.spaces === "all" ? (value: string) => value : readable;
  const spaces = spaceScope(actor, "s.key");
  const projects = projectScope(actor, "p.id");
  return {
    sql: `
  WITH own(key) AS MATERIALIZED (SELECT s.key FROM spaces s WHERE ${spaces.sql}),
    seen(id, key) AS MATERIALIZED (SELECT p.id, p.key FROM projects p WHERE ${projects.sql})
  SELECT v.id, ts.key || '-' || t.number AS ticket, p.key AS project, v.actor_label, v.at, v.kind,
    ${read("v.old_value")} AS old, ${read("v.new_value")} AS new,
    a.id AS a_id, a.kind AS a_kind, a.name AS a_name
  FROM activity v
  JOIN actors a ON a.id = v.actor_id
  LEFT JOIN tickets t ON t.id = v.ticket_id LEFT JOIN spaces ts ON ts.id = t.space_id
  LEFT JOIN projects p ON p.id = v.project_id`,
    params: [...spaces.params, ...projects.params],
  };
}

/**
 * SQL condition on a row: its ticket is in one of these spaces, or its project covers one. A change
 * between two values the actor reads the same is left out: it would tell that something is hidden.
 */
function rowScope(of: Scope): Sql {
  const ticket = spaceScope(of, "ts.key");
  const project = projectScope(of, "v.project_id");
  return {
    // Nested so that the values are read only for the rows in scope.
    sql: `CASE WHEN CASE WHEN v.ticket_id IS NOT NULL THEN ${ticket.sql} ELSE ${project.sql} END
      THEN old IS NOT new OR (old IS v.old_value AND new IS v.new_value) ELSE 0 END`,
    params: [...ticket.params, ...project.params],
  };
}

function toActivity(r: ActivityRow): Activity {
  return {
    id: r.id,
    ticket: r.ticket,
    project: r.ticket === null ? r.project : null,
    actor: actorRef(r.a_id, r.a_kind, r.a_name),
    actorLabel: r.actor_label,
    at: iso(r.at),
    kind: r.kind as Activity["kind"],
    old: r.old,
    new: r.new,
  };
}

/**
 * Newest first, for one ticket, one project (its own rows) or everything visible; `spaces` keeps
 * only the rows of these spaces.
 */
export function listActivity(
  db: Db,
  actor: Actor,
  query: ActivityQuery = {},
  spaces?: readonly string[],
): ActivityPage {
  const q = parse(ActivityQuery, query);
  const select = activitySql(actor);
  const scope = rowScope(narrow(actor, spaces));
  const where = [scope.sql];
  const params: Param[] = [...select.params, ...scope.params];
  if (q.ticket) {
    where.push("v.ticket_id = ?");
    params.push(getTicketCore(db, actor, q.ticket).id);
  }
  if (q.project) {
    where.push("v.project_id = ? AND v.ticket_id IS NULL");
    params.push(findProject(db, actor, q.project).id);
  }
  if (q.actorKind) {
    where.push("a.kind = ?");
    params.push(q.actorKind);
  }
  if (q.cursor) {
    const [at, id] = decodeCursor(q.cursor, 2) as [number, number];
    where.push("(v.at < ? OR (v.at = ? AND v.id < ?))");
    params.push(at, at, id);
  }
  const rows = db.all<ActivityRow>(
    `${select.sql} WHERE ${where.join(" AND ")} ORDER BY v.at DESC, v.id DESC LIMIT ? + 1`,
    ...params,
    q.limit,
  );
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    items: page.map(toActivity),
    nextCursor: rows.length > q.limit && last ? encodeCursor([last.at, last.id]) : null,
  };
}
