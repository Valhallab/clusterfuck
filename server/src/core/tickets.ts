import { OPEN_STATES, PRIORITIES, type TicketState } from "#shared/common.ts";
import {
  type CreatedTickets,
  CreateTicketInput,
  CreateTicketsInput,
  type TicketDetail,
  TicketListQuery,
  type TicketPage,
  type TicketRow,
  UpdateTicketInput,
} from "#shared/tickets.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import {
  actorRef,
  assertWriteSpace,
  canSee,
  decodeCursor,
  encodeCursor,
  getActiveActor,
  getSpace,
  getTicketCore,
  getTicketCoreById,
  iso,
  jsonList,
  listComments,
  logActivity,
  projectScope,
  type Sql,
  spaceScope,
  splitKey,
  type TicketCore,
  ticketRef,
} from "./base.ts";
import { invalid, notFound, parse } from "./errors.ts";
import { insertLink, SIDES } from "./links.ts";
import { findMilestone, findProject } from "./projects.ts";
import { REQUEST_SQL, type RequestRow, toRequest } from "./requests.ts";
import { ftsQuery } from "./search.ts";

// ---------- state dates ----------

type StateDates = {
  started_at: number | null;
  completed_at: number | null;
  canceled_at: number | null;
};

/**
 * Dates implied by a state change: in_progress / in_review set the start if empty,
 * done sets the end, canceled / duplicate set the cancellation; going back clears
 * every date that became false.
 */
export function stateDates(state: TicketState, prev: StateDates, now: number): StateDates {
  switch (state) {
    case "backlog":
    case "todo":
      return { started_at: null, completed_at: null, canceled_at: null };
    case "in_progress":
    case "in_review":
      return { started_at: prev.started_at ?? now, completed_at: null, canceled_at: null };
    case "done":
      return {
        started_at: prev.started_at,
        completed_at: prev.completed_at ?? now,
        canceled_at: null,
      };
    case "canceled":
    case "duplicate":
      return {
        started_at: prev.started_at,
        completed_at: null,
        canceled_at: prev.canceled_at ?? now,
      };
  }
}

// ---------- shared lookups ----------

function labelIds(db: Db, names: readonly string[]): { id: number; name: string }[] {
  if (names.length === 0) return [];
  const rows = db.all<{ id: number; name: string }>(
    "SELECT id, name FROM labels WHERE name IN (SELECT value FROM json_each(?))",
    jsonList(names),
  );
  const missing = names.filter((n) => !rows.some((r) => r.name.toLowerCase() === n.toLowerCase()));
  if (missing.length) {
    const known = db
      .all<{ name: string }>("SELECT name FROM labels ORDER BY name")
      .map((r) => r.name);
    throw invalid(
      `labels: unknown ${missing.map((m) => JSON.stringify(m)).join(", ")}; known labels: ${known.join(", ") || "none"}`,
    );
  }
  return rows;
}

function projectFor(
  db: Db,
  actor: Actor,
  key: string,
  spaceKey: string,
): { id: number; key: string } {
  const p = findProject(db, actor, key);
  if (!p.spaces.includes(spaceKey))
    throw invalid(
      `project: ${p.key} does not cover space ${spaceKey}; add the space to the project or pick another one`,
    );
  return p;
}

function milestoneFor(
  db: Db,
  actor: Actor,
  id: number,
  projectId: number | null,
): { id: number; name: string } {
  const m = findMilestone(db, actor, id);
  if (m.project.id !== projectId)
    throw invalid(`milestone: milestone ${id} belongs to another project; set its project too`);
  return m;
}

/** Refuses a parent that is the ticket itself or one of its descendants. */
function assertNoCycle(db: Db, ticketId: number, parentId: number): void {
  const hit = db.get(
    `WITH RECURSIVE up(id) AS (SELECT ?1 UNION SELECT t.parent_id FROM tickets t JOIN up ON t.id = up.id
       WHERE t.parent_id IS NOT NULL)
     SELECT 1 FROM up WHERE id = ?2`,
    parentId,
    ticketId,
  );
  if (hit) throw invalid("parent: this would make a ticket its own ancestor");
}

/**
 * Joins the project (p), milestone (m) and parent (pt, ps) of ticket t, only when the actor may see
 * them: a hidden one reads as none everywhere. A parent is there when ps is.
 */
function refJoins(actor: Actor): Sql {
  const project = projectScope(actor, "p.id");
  const parent = spaceScope(actor, "ps.key");
  return {
    sql: `LEFT JOIN projects p ON p.id = t.project_id AND ${project.sql}
     LEFT JOIN milestones m ON m.id = t.milestone_id AND m.project_id = p.id
     LEFT JOIN tickets pt ON pt.id = t.parent_id
     LEFT JOIN spaces ps ON ps.id = pt.space_id AND ${parent.sql}`,
    params: [...project.params, ...parent.params],
  };
}

type Refs = Pick<TicketCore, "project_id" | "milestone_id" | "parent_id">;

/**
 * What the ticket refers to, as the actor reads it. A patch is compared to this: asking for none
 * where something hidden is changes nothing.
 */
function asSeen(db: Db, actor: Actor, t: TicketCore): Refs {
  if (actor.spaces === "all") return t;
  const refs = refJoins(actor);
  return db.one<Refs>(
    `SELECT p.id AS project_id, m.id AS milestone_id, iif(ps.id IS NULL, NULL, pt.id) AS parent_id
     FROM tickets t
     ${refs.sql}
     WHERE t.id = ?`,
    ...refs.params,
    t.id,
  );
}

// ---------- create ----------

type NewTicket = ReturnType<typeof CreateTicketInput.parse>;

/** Inserts one ticket (no parent, no links) and logs its creation. Inside a transaction. */
function insertTicket(db: Db, actor: Actor, t: Omit<NewTicket, "parent">, now: number): TicketCore {
  const space = getSpace(db, actor, t.space);
  assertWriteSpace(actor, space.key);
  const project = t.project ? projectFor(db, actor, t.project, space.key) : null;
  const milestone =
    t.milestone !== undefined ? milestoneFor(db, actor, t.milestone, project?.id ?? null) : null;
  if (t.assignee !== undefined) getActiveActor(db, t.assignee);
  const labels = labelIds(db, t.labels);
  const dates = stateDates(
    t.state,
    { started_at: null, completed_at: null, canceled_at: null },
    now,
  );
  const number = (
    db.get<{ last_number: number }>(
      "UPDATE spaces SET last_number = last_number + 1 WHERE id = ? RETURNING last_number",
      space.id,
    ) as { last_number: number }
  ).last_number;
  const { lastId } = db.run(
    `INSERT INTO tickets (space_id, number, title, description, agent_notes, state, priority,
       project_id, milestone_id, assignee_id, git_branch, due_date, created_at, updated_at,
       started_at, completed_at, canceled_at, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    space.id,
    number,
    t.title,
    t.description,
    t.agentNotes,
    t.state,
    t.priority,
    project?.id ?? null,
    milestone?.id ?? null,
    t.assignee ?? null,
    t.gitBranch ?? null,
    t.dueDate ?? null,
    now,
    now,
    dates.started_at,
    dates.completed_at,
    dates.canceled_at,
    actor.id,
  );
  for (const l of labels)
    db.run("INSERT INTO ticket_labels (ticket_id, label_id) VALUES (?, ?)", lastId, l.id);
  logActivity(db, actor, { ticketId: lastId, kind: "created", new: t.state, at: now });
  return getTicketCoreById(db, lastId);
}

function setParent(
  db: Db,
  actor: Actor,
  child: TicketCore,
  parent: TicketCore | null,
  now: number,
): void {
  if (parent) assertNoCycle(db, child.id, parent.id);
  db.run("UPDATE tickets SET parent_id = ? WHERE id = ?", parent?.id ?? null, child.id);
  logActivity(db, actor, { ticketId: child.id, kind: "parent", new: parent?.key ?? null, at: now });
}

/** Creates one ticket and returns it in full. */
export function createTicket(db: Db, actor: Actor, input: CreateTicketInput): TicketDetail {
  const t = parse(CreateTicketInput, input);
  const id = db.tx(() => {
    const now = Date.now();
    const created = insertTicket(db, actor, t, now);
    if (t.parent) setParent(db, actor, created, getTicketCore(db, actor, t.parent), now);
    return created.id;
  });
  return getTicketById(db, actor, id);
}

/**
 * Creates several tickets with their parents and links in one go (splitting a feature):
 * everything is written, or nothing. Items point at each other by `ref`.
 */
export function createTickets(db: Db, actor: Actor, input: CreateTicketsInput): CreatedTickets {
  const { tickets } = parse(CreateTicketsInput, input);
  const seen = new Set<string>();
  for (const [i, t] of tickets.entries()) {
    if (t.ref === undefined) continue;
    if (seen.has(t.ref)) throw invalid(`tickets.${i}.ref: "${t.ref}" is used twice`);
    seen.add(t.ref);
  }
  const refs = new Map<string, TicketCore>();

  return db.tx(() => {
    const now = Date.now();
    const created = tickets.map((t) => {
      const { ref, links: _links, parent: _parent, ...fields } = t;
      const row = insertTicket(db, actor, fields, now);
      if (ref !== undefined) refs.set(ref, row);
      return row;
    });
    const resolve = (target: string, where: string): TicketCore => {
      const own = refs.get(target);
      if (own) return own;
      if (/^[A-Za-z][A-Za-z0-9]{1,9}-[1-9][0-9]{0,8}$/.test(target))
        return getTicketCore(db, actor, target.toUpperCase());
      throw invalid(`${where}: "${target}" is neither a ref of this batch nor a ticket identifier`);
    };
    for (const [i, t] of tickets.entries()) {
      const row = created[i] as TicketCore;
      if (t.parent !== undefined)
        setParent(db, actor, row, resolve(t.parent, `tickets.${i}.parent`), now);
      for (const [j, l] of t.links.entries()) {
        const target = resolve(l.target, `tickets.${i}.links.${j}.target`);
        insertLink(db, actor, l.kind, row, target, now);
      }
    }
    return {
      keys: created.map((c) => c.key),
      refs: Object.fromEntries([...refs].map(([ref, row]) => [ref, row.key])),
    };
  });
}

// ---------- update ----------

/** Changes only the fields present. Each real change gets one activity row. */
export function updateTicket(
  db: Db,
  actor: Actor,
  key: string,
  patch: UpdateTicketInput,
): TicketDetail {
  const p = parse(UpdateTicketInput, patch);
  const id = db.tx(() => {
    const t = getTicketCore(db, actor, key);
    assertWriteSpace(actor, t.space_key);
    const now = Date.now();
    const set: Record<string, Param> = {};
    const log = (
      kind: Parameters<typeof logActivity>[2]["kind"],
      old: string | null,
      value: string | null,
      projectId?: number | null,
    ) => logActivity(db, actor, { ticketId: t.id, projectId, kind, old, new: value, at: now });

    if (p.title !== undefined && p.title !== t.title) {
      set.title = p.title;
      log("title", t.title, p.title);
    }
    if (p.description !== undefined && p.description !== t.description) {
      set.description = p.description;
      log("description", null, null);
    }
    if (p.agentNotes !== undefined && p.agentNotes !== t.agent_notes) {
      set.agent_notes = p.agentNotes;
      log("agent_notes", null, null);
    }
    if (p.state !== undefined && p.state !== t.state) {
      Object.assign(set, { state: p.state, ...stateDates(p.state, t, now) });
      log("state", t.state, p.state);
    }
    if (p.priority !== undefined && p.priority !== t.priority) {
      set.priority = p.priority;
      log("priority", t.priority, p.priority);
    }

    // Project and milestone move together: a new project drops a milestone of the old one.
    const seen = asSeen(db, actor, t);
    let projectId = t.project_id;
    if (p.project !== undefined) {
      const next = p.project === null ? null : projectFor(db, actor, p.project, t.space_key);
      if ((next?.id ?? null) !== seen.project_id) {
        projectId = next?.id ?? null;
        set.project_id = projectId;
        const old = t.project_id === null ? null : projectKeyById(db, t.project_id);
        log("project", old, next?.key ?? null);
      }
    }
    let milestoneId = projectId === t.project_id ? t.milestone_id : null;
    if (p.milestone !== undefined) {
      const next = p.milestone === null ? null : milestoneFor(db, actor, p.milestone, projectId).id;
      if (next !== seen.milestone_id) milestoneId = next;
    }
    if (milestoneId !== t.milestone_id) {
      set.milestone_id = milestoneId;
      const from = milestoneById(db, t.milestone_id);
      const to = milestoneById(db, milestoneId);
      // A row says the project of the milestones it names: two rows when each has its own.
      if (from && to && from.project_id !== to.project_id) {
        log("milestone", from.name, null, from.project_id);
        log("milestone", null, to.name, to.project_id);
      } else log("milestone", from?.name ?? null, to?.name ?? null, (from ?? to)?.project_id);
    }

    if (p.assignee !== undefined && p.assignee !== t.assignee_id) {
      const next = p.assignee === null ? null : getActiveActor(db, p.assignee);
      set.assignee_id = next?.id ?? null;
      log("assignee", actorName(db, t.assignee_id), next?.name ?? null);
    }
    if (p.parent !== undefined) {
      const parent = p.parent === null ? null : getTicketCore(db, actor, p.parent);
      if ((parent?.id ?? null) !== seen.parent_id) {
        if (parent) assertNoCycle(db, t.id, parent.id);
        set.parent_id = parent?.id ?? null;
        log(
          "parent",
          t.parent_id === null ? null : getTicketCoreById(db, t.parent_id).key,
          parent?.key ?? null,
        );
      }
    }
    if (p.gitBranch !== undefined && p.gitBranch !== t.git_branch) {
      set.git_branch = p.gitBranch;
      log("git_branch", t.git_branch, p.gitBranch);
    }
    if (p.dueDate !== undefined && p.dueDate !== t.due_date) {
      set.due_date = p.dueDate;
      log("due_date", t.due_date, p.dueDate);
    }
    if (p.archived !== undefined && p.archived !== (t.archived_at !== null)) {
      set.archived_at = p.archived ? now : null;
      log("archived", String(!p.archived), String(p.archived));
    }

    let labelsChanged = false;
    const remove = labelIds(db, p.removeLabels ?? []);
    for (const l of remove) {
      if (
        db.run("DELETE FROM ticket_labels WHERE ticket_id = ? AND label_id = ?", t.id, l.id).changes
      ) {
        log("label_removed", l.name, null);
        labelsChanged = true;
      }
    }
    for (const l of labelIds(db, p.addLabels ?? [])) {
      if (
        db.run(
          "INSERT OR IGNORE INTO ticket_labels (ticket_id, label_id) VALUES (?, ?)",
          t.id,
          l.id,
        ).changes
      ) {
        log("label_added", null, l.name);
        labelsChanged = true;
      }
    }

    const columns = Object.keys(set);
    if (columns.length || labelsChanged) {
      set.updated_at = now;
      const names = Object.keys(set);
      db.run(
        `UPDATE tickets SET ${names.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
        ...names.map((c) => set[c] as Param),
        t.id,
      );
    }
    return t.id;
  });
  return getTicketById(db, actor, id);
}

function projectKeyById(db: Db, id: number): string | null {
  return db.get<{ key: string }>("SELECT key FROM projects WHERE id = ?", id)?.key ?? null;
}
function milestoneById(
  db: Db,
  id: number | null,
): { name: string; project_id: number } | undefined {
  return id === null
    ? undefined
    : db.get("SELECT name, project_id FROM milestones WHERE id = ?", id);
}
function actorName(db: Db, id: number | null): string | null {
  return id === null
    ? null
    : (db.get<{ name: string }>("SELECT name FROM actors WHERE id = ?", id)?.name ?? null);
}

// ---------- list ----------

const PRIORITY_RANK = `CASE t.priority ${PRIORITIES.map((p, i) => `WHEN '${p}' THEN ${i}`).join(" ")} END`;
const SORT_EXPR = {
  updated: "t.updated_at",
  created: "t.created_at",
  priority: PRIORITY_RANK,
  number: "t.number",
} as const;

type ListRow = {
  id: number;
  key: string;
  title: string;
  state: string;
  priority: string;
  project: string | null;
  milestone: string | null;
  parent: string | null;
  a_id: number | null;
  a_kind: string | null;
  a_name: string | null;
  labels: string;
  updated_at: number;
  sort_value: number;
};

/** Filtered, sorted, cursor-paginated compact rows. One query per page (plus lookups of filter values). */
export function listTickets(db: Db, actor: Actor, query: TicketListQuery = {}): TicketPage {
  const q = parse(TicketListQuery, query);
  const where: string[] = [];
  const params: Param[] = [];
  const add = (sql: string, ...values: Param[]) => {
    where.push(sql);
    params.push(...values);
  };
  const scope = spaceScope(actor, "s.key");
  add(scope.sql, ...scope.params);
  if (q.space) add("s.key IN (SELECT value FROM json_each(?))", jsonList(q.space));
  if (q.project) add("t.project_id = ?", findProject(db, actor, q.project).id);
  if (q.milestone !== undefined)
    add("t.milestone_id = ?", findMilestone(db, actor, q.milestone).id);
  if (q.state === "open") add("t.state IN (SELECT value FROM json_each(?))", jsonList(OPEN_STATES));
  else if (q.state) add("t.state IN (SELECT value FROM json_each(?))", jsonList(q.state));
  if (q.priority) add("t.priority IN (SELECT value FROM json_each(?))", jsonList(q.priority));
  if (q.label) {
    labelIds(db, q.label);
    add(
      `t.id IN (SELECT tl.ticket_id FROM ticket_labels tl JOIN labels l ON l.id = tl.label_id
        WHERE l.name IN (SELECT value FROM json_each(?)))`,
      jsonList(q.label),
    );
  }
  if (q.assignee === "none") add("t.assignee_id IS NULL");
  else if (q.assignee !== undefined) add("t.assignee_id = ?", q.assignee);
  if (q.parent === "none") add("ps.id IS NULL");
  else if (q.parent !== undefined) add("t.parent_id = ?", getTicketCore(db, actor, q.parent).id);
  if (q.text !== undefined) {
    const match = ftsQuery(q.text);
    if (match === null) add("0");
    else add("t.id IN (SELECT rowid FROM tickets_fts WHERE tickets_fts MATCH ?)", match);
  }
  if (q.updatedSince) add("t.updated_at >= ?", Date.parse(q.updatedSince));
  if (!q.includeArchived) add("t.archived_at IS NULL");

  const sort = SORT_EXPR[q.sort];
  const cmp = q.order === "desc" ? "<" : ">";
  if (q.cursor) {
    const [value, id] = decodeCursor(q.cursor, 2) as [number, number];
    add(`(${sort} ${cmp} ? OR (${sort} = ? AND t.id ${cmp} ?))`, value, value, id);
  }
  const refs = refJoins(actor);
  const rows = db.all<ListRow>(
    `SELECT t.id, s.key || '-' || t.number AS key, t.title, t.state, t.priority,
       p.key AS project, m.name AS milestone, ps.key || '-' || pt.number AS parent,
       a.id AS a_id, a.kind AS a_kind, a.name AS a_name, t.updated_at, ${sort} AS sort_value,
       (SELECT json_group_array(l.name) FROM ticket_labels tl JOIN labels l ON l.id = tl.label_id
          WHERE tl.ticket_id = t.id) AS labels
     FROM tickets t
     JOIN spaces s ON s.id = t.space_id
     ${refs.sql}
     LEFT JOIN actors a ON a.id = t.assignee_id
     WHERE ${where.join(" AND ")}
     ORDER BY sort_value ${q.order}, t.id ${q.order}
     LIMIT ?`,
    ...refs.params,
    ...params,
    q.limit + 1,
  );
  const page = rows.slice(0, q.limit);
  const last = page.at(-1);
  return {
    items: page.map(toRow),
    nextCursor: rows.length > q.limit && last ? encodeCursor([last.sort_value, last.id]) : null,
  };
}

function toRow(r: ListRow): TicketRow {
  return {
    key: r.key,
    title: r.title,
    state: r.state as TicketRow["state"],
    priority: r.priority as TicketRow["priority"],
    project: r.project,
    milestone: r.milestone,
    parent: r.parent,
    assignee: r.a_id === null ? null : actorRef(r.a_id, r.a_kind ?? "", r.a_name ?? ""),
    labels: (JSON.parse(r.labels) as string[]).sort(),
    updatedAt: iso(r.updated_at),
  };
}

// ---------- detail ----------

/** Everything about one ticket, in a fixed number of queries (7). */
export function getTicket(db: Db, actor: Actor, key: string): TicketDetail {
  const { space, number } = splitKey(key);
  return readTicket(db, actor, "s.key = ? AND t.number = ?", [space, number], key);
}

function getTicketById(db: Db, actor: Actor, id: number): TicketDetail {
  return readTicket(db, actor, "t.id = ?", [id], `#${id}`);
}

type DetailRow = {
  id: number;
  key: string;
  space_key: string;
  number: number;
  title: string;
  description: string;
  agent_notes: string;
  state: string;
  priority: string;
  git_branch: string | null;
  due_date: string | null;
  created_at: number;
  updated_at: number;
  started_at: number | null;
  completed_at: number | null;
  canceled_at: number | null;
  archived_at: number | null;
  p_key: string | null;
  p_name: string | null;
  m_id: number | null;
  m_name: string | null;
  parent_key: string | null;
  parent_title: string | null;
  parent_state: string | null;
  a_id: number | null;
  a_kind: string | null;
  a_name: string | null;
  c_id: number;
  c_kind: string;
  c_name: string;
};

function readTicket(
  db: Db,
  actor: Actor,
  cond: string,
  params: Param[],
  label: string,
): TicketDetail {
  const refs = refJoins(actor);
  const t = db.get<DetailRow>(
    `SELECT t.id, s.key || '-' || t.number AS key, s.key AS space_key, t.number, t.title,
       t.description, t.agent_notes, t.state, t.priority, t.git_branch, t.due_date, t.created_at,
       t.updated_at, t.started_at, t.completed_at, t.canceled_at, t.archived_at,
       p.key AS p_key, p.name AS p_name, m.id AS m_id, m.name AS m_name,
       ps.key || '-' || pt.number AS parent_key, pt.title AS parent_title, pt.state AS parent_state,
       a.id AS a_id, a.kind AS a_kind, a.name AS a_name,
       c.id AS c_id, c.kind AS c_kind, c.name AS c_name
     FROM tickets t
     JOIN spaces s ON s.id = t.space_id
     JOIN actors c ON c.id = t.created_by
     ${refs.sql}
     LEFT JOIN actors a ON a.id = t.assignee_id
     WHERE ${cond}`,
    ...refs.params,
    ...params,
  );
  if (!t || !canSee(actor, t.space_key)) throw notFound(`Ticket ${label}`);
  const scope = spaceScope(actor, "s.key");

  const labels = db
    .all<{ name: string }>(
      `SELECT l.name FROM ticket_labels tl JOIN labels l ON l.id = tl.label_id
       WHERE tl.ticket_id = ? ORDER BY l.name`,
      t.id,
    )
    .map((r) => r.name);

  const links = db.all<{
    id: number;
    kind: keyof typeof SIDES;
    outbound: number;
    key: string;
    title: string;
    state: string;
  }>(
    `WITH me(id) AS (SELECT ?)
     SELECT k.id, k.kind, k.from_id = me.id AS outbound, s.key || '-' || o.number AS key, o.title,
       o.state
     FROM me JOIN ticket_links k ON me.id IN (k.from_id, k.to_id)
     JOIN tickets o ON o.id = CASE WHEN k.from_id = me.id THEN k.to_id ELSE k.from_id END
     JOIN spaces s ON s.id = o.space_id
     WHERE ${scope.sql}
     ORDER BY k.kind, key`,
    t.id,
    ...scope.params,
  );

  const children = db.all<{ key: string; title: string; state: string }>(
    `SELECT s.key || '-' || c.number AS key, c.title, c.state FROM tickets c
     JOIN spaces s ON s.id = c.space_id WHERE c.parent_id = ? AND ${scope.sql} ORDER BY c.id`,
    t.id,
    ...scope.params,
  );

  const attachments = db.all<{
    id: number;
    title: string;
    subtitle: string;
    url: string;
    created_at: number;
  }>(
    "SELECT id, title, subtitle, url, created_at FROM attachments WHERE ticket_id = ? ORDER BY id",
    t.id,
  );

  const requests = db.all<RequestRow>(
    `${REQUEST_SQL} WHERE r.ticket_id = ? ORDER BY r.asked_at, r.id`,
    t.id,
  );

  return {
    key: t.key,
    space: t.space_key,
    number: t.number,
    title: t.title,
    description: t.description,
    agentNotes: t.agent_notes,
    state: t.state as TicketDetail["state"],
    priority: t.priority as TicketDetail["priority"],
    project: t.p_key === null ? null : { key: t.p_key, name: t.p_name ?? "" },
    milestone: t.m_id === null ? null : { id: t.m_id, name: t.m_name ?? "" },
    parent:
      t.parent_key === null
        ? null
        : ticketRef({
            key: t.parent_key,
            title: t.parent_title ?? "",
            state: t.parent_state ?? "",
          }),
    children: children.map(ticketRef),
    assignee: t.a_id === null ? null : actorRef(t.a_id, t.a_kind ?? "", t.a_name ?? ""),
    gitBranch: t.git_branch,
    dueDate: t.due_date,
    labels,
    links: links.map((l) => ({
      id: l.id,
      kind: SIDES[l.kind][l.outbound === 1 ? 0 : 1],
      ticket: ticketRef(l),
    })),
    attachments: attachments.map((a) => ({
      id: a.id,
      title: a.title,
      subtitle: a.subtitle,
      url: a.url,
      createdAt: iso(a.created_at),
    })),
    comments: listComments(db, "ticket_id", t.id),
    requests: requests.map(toRequest),
    createdBy: actorRef(t.c_id, t.c_kind, t.c_name),
    createdAt: iso(t.created_at),
    updatedAt: iso(t.updated_at),
    startedAt: iso(t.started_at),
    completedAt: iso(t.completed_at),
    canceledAt: iso(t.canceled_at),
    archivedAt: iso(t.archived_at),
  };
}
