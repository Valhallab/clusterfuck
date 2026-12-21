import { DROPPED_STATES } from "#shared/common.ts";
import {
  CreateProjectInput,
  type Milestone,
  MilestoneInput,
  type ProjectDetail,
  ProjectListQuery,
  type ProjectState,
  type ProjectSummary,
  UpdateMilestoneInput,
  UpdateProjectInput,
} from "#shared/projects.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import {
  assertWriteSpace,
  getSpace,
  iso,
  jsonList,
  listComments,
  logActivity,
  narrow,
  projectScope,
  type Sql,
  spaceScope,
} from "./base.ts";
import { conflict, notFound, parse } from "./errors.ts";

type ProjectRow = {
  id: number;
  key: string;
  name: string;
  summary: string;
  content: string;
  state: ProjectState;
  priority: string;
  space: string;
  spaces: string;
  start_date: string | null;
  target_date: string | null;
  created_at: number;
  updated_at: number;
  started_at: number | null;
  completed_at: number | null;
  canceled_at: number | null;
  archived_at: number | null;
  done: number;
  total: number;
};

const DROPPED = `(${DROPPED_STATES.map((s) => `'${s}'`).join(", ")})`;

/**
 * Project columns, its spaces (main first) as JSON, and its progress, as seen by the actor:
 * hidden spaces are left out of `spaces` (except the main one, already in the key) and their
 * tickets out of the counts. The scope comes first in the parameters.
 */
function projectSql(actor: Actor): Sql {
  const all = actor.spaces === "all";
  return {
    sql: `
  WITH seen(key) AS (${all ? "SELECT key FROM spaces" : "SELECT value FROM json_each(?)"})
  SELECT p.id, p.key, p.name, p.summary, p.content, p.state, p.priority, ms.key AS space,
    p.start_date, p.target_date, p.created_at, p.updated_at, p.started_at, p.completed_at,
    p.canceled_at, p.archived_at,
    (SELECT json_group_array(key) FROM (
       SELECT ms.key AS key UNION ALL
       SELECT os.key FROM project_spaces x JOIN spaces os ON os.id = x.space_id
       WHERE x.project_id = p.id AND os.id <> p.space_id AND os.key IN seen)) AS spaces,
    (SELECT count(*) FROM tickets t JOIN spaces ts ON ts.id = t.space_id
     WHERE t.project_id = p.id AND t.state = 'done' AND ts.key IN seen) AS done,
    (SELECT count(*) FROM tickets t JOIN spaces ts ON ts.id = t.space_id
     WHERE t.project_id = p.id AND t.state NOT IN ${DROPPED} AND ts.key IN seen) AS total
  FROM projects p JOIN spaces ms ON ms.id = p.space_id`,
    params: actor.spaces === "all" ? [] : [jsonList(actor.spaces)],
  };
}

function toSummary(r: ProjectRow): ProjectSummary {
  return {
    key: r.key,
    name: r.name,
    summary: r.summary,
    state: r.state,
    priority: r.priority as ProjectSummary["priority"],
    space: r.space,
    spaces: JSON.parse(r.spaces) as string[],
    startDate: r.start_date,
    targetDate: r.target_date,
    progress: { done: r.done, total: r.total },
    updatedAt: iso(r.updated_at),
  };
}

/** The project if the actor can see it. */
function visibleProject(db: Db, actor: Actor, key: string): ProjectRow | undefined {
  const v = projectScope(actor, "id");
  const p = projectSql(actor);
  return db.get<ProjectRow>(
    `SELECT * FROM (${p.sql}) WHERE key = ? AND ${v.sql}`,
    ...p.params,
    key,
    ...v.params,
  );
}

function getProjectRow(db: Db, actor: Actor, key: string): ProjectRow {
  const row = visibleProject(db, actor, key);
  if (!row) throw notFound(`Project ${key}`);
  return row;
}

/** Id, key and spaces of a visible project; `not_found` otherwise. */
export function findProject(
  db: Db,
  actor: Actor,
  key: string,
): { id: number; key: string; spaces: string[] } {
  const r = getProjectRow(db, actor, key);
  return { id: r.id, key: r.key, spaces: JSON.parse(r.spaces) as string[] };
}

export function listProjects(db: Db, actor: Actor, query: ProjectListQuery = {}): ProjectSummary[] {
  const q = parse(ProjectListQuery, query);
  const v = projectScope(narrow(actor, q.space), "id");
  const p = projectSql(actor);
  const where = [v.sql];
  const params: Param[] = [...p.params, ...v.params];
  if (q.state) {
    where.push("state IN (SELECT value FROM json_each(?))");
    params.push(jsonList(q.state));
  }
  if (!q.includeArchived) where.push("archived_at IS NULL");
  return db
    .all<ProjectRow>(
      `SELECT * FROM (${p.sql}) WHERE ${where.join(" AND ")} ORDER BY updated_at DESC`,
      ...params,
    )
    .map(toSummary);
}

/** A project with its milestones (and their progress) and comments. Fixed query count (3). */
export function getProject(db: Db, actor: Actor, key: string): ProjectDetail {
  const p = getProjectRow(db, actor, key);
  const scope = spaceScope(actor, "s.key");
  const milestones = db.all<{
    id: number;
    name: string;
    description: string;
    sort_order: number;
    target_date: string | null;
    done: number;
    total: number;
  }>(
    `WITH seen(id) AS (SELECT s.id FROM spaces s WHERE ${scope.sql})
     SELECT m.id, m.name, m.description, m.sort_order, m.target_date,
       (SELECT count(*) FROM tickets t WHERE t.milestone_id = m.id AND t.state = 'done'
          AND t.space_id IN seen) AS done,
       (SELECT count(*) FROM tickets t WHERE t.milestone_id = m.id AND t.state NOT IN ${DROPPED}
          AND t.space_id IN seen) AS total
     FROM milestones m WHERE m.project_id = ? ORDER BY m.sort_order, m.id`,
    ...scope.params,
    p.id,
  );
  return {
    ...toSummary(p),
    content: p.content,
    milestones: milestones.map(
      (m): Milestone => ({
        id: m.id,
        name: m.name,
        description: m.description,
        order: m.sort_order,
        targetDate: m.target_date,
        progress: { done: m.done, total: m.total },
      }),
    ),
    comments: listComments(db, "project_id", p.id),
    createdAt: iso(p.created_at),
    startedAt: iso(p.started_at),
    completedAt: iso(p.completed_at),
    canceledAt: iso(p.canceled_at),
    archivedAt: iso(p.archived_at),
  };
}

type ProjectDates = {
  started_at: number | null;
  completed_at: number | null;
  canceled_at: number | null;
};

/** Same rule as tickets: entering a state dates it, going back clears dates that became false. */
export function projectDates(state: ProjectState, prev: ProjectDates, now: number): ProjectDates {
  switch (state) {
    case "planned":
      return { started_at: null, completed_at: null, canceled_at: null };
    case "in_progress":
      return { started_at: prev.started_at ?? now, completed_at: null, canceled_at: null };
    case "completed":
      return {
        started_at: prev.started_at,
        completed_at: prev.completed_at ?? now,
        canceled_at: null,
      };
    case "canceled":
      return {
        started_at: prev.started_at,
        completed_at: null,
        canceled_at: prev.canceled_at ?? now,
      };
  }
}

/**
 * Replaces the other spaces of a project among those the actor can see; coverage of spaces
 * outside the actor's scope stays untouched.
 */
function setOtherSpaces(
  db: Db,
  actor: Actor,
  projectId: number,
  mainId: number,
  keys: readonly string[],
): void {
  const scope = spaceScope(actor, "s.key");
  db.run(
    `DELETE FROM project_spaces WHERE project_id = ?
       AND space_id IN (SELECT s.id FROM spaces s WHERE ${scope.sql})`,
    projectId,
    ...scope.params,
  );
  for (const key of new Set(keys)) {
    const s = getSpace(db, actor, key);
    if (s.id !== mainId)
      db.run("INSERT INTO project_spaces (project_id, space_id) VALUES (?, ?)", projectId, s.id);
  }
}

/** New project `P-<main space>-<next global number>`. */
export function createProject(db: Db, actor: Actor, input: CreateProjectInput): ProjectDetail {
  const p = parse(CreateProjectInput, input);
  const key = db.tx(() => {
    const space = getSpace(db, actor, p.space);
    assertWriteSpace(actor, space.key);
    const number = (
      db.get<{ n: number }>("SELECT coalesce(max(number), 0) + 1 AS n FROM projects") as {
        n: number;
      }
    ).n;
    const key = `P-${space.key}-${number}`;
    const now = Date.now();
    const dates = projectDates(
      p.state,
      { started_at: null, completed_at: null, canceled_at: null },
      now,
    );
    const { lastId } = db.run(
      `INSERT INTO projects (number, key, space_id, name, summary, content, state, priority, start_date,
         target_date, created_at, updated_at, started_at, completed_at, canceled_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      number,
      key,
      space.id,
      p.name,
      p.summary,
      p.content,
      p.state,
      p.priority,
      p.startDate ?? null,
      p.targetDate ?? null,
      now,
      now,
      dates.started_at,
      dates.completed_at,
      dates.canceled_at,
      actor.id,
    );
    setOtherSpaces(db, actor, lastId, space.id, p.otherSpaces);
    logActivity(db, actor, { projectId: lastId, kind: "project_created", new: p.name, at: now });
    return key;
  });
  return getProject(db, actor, key);
}

/** Changes only the fields present; writing needs the project's main space. */
export function updateProject(
  db: Db,
  actor: Actor,
  key: string,
  patch: UpdateProjectInput,
): ProjectDetail {
  const p = parse(UpdateProjectInput, patch);
  db.tx(() => {
    const row = getProjectRow(db, actor, key);
    assertWriteSpace(actor, row.space);
    const now = Date.now();
    const set: Record<string, Param> = {};
    const log = (
      kind: "state" | "priority" | "title" | "description" | "archived" | "project_updated",
      old: string | null,
      value: string | null,
    ) => logActivity(db, actor, { projectId: row.id, kind, old, new: value, at: now });
    if (p.name !== undefined && p.name !== row.name) {
      set.name = p.name;
      log("title", row.name, p.name);
    }
    if (p.summary !== undefined && p.summary !== row.summary) {
      set.summary = p.summary;
      log("description", null, null);
    }
    if (p.content !== undefined && p.content !== row.content) {
      set.content = p.content;
      log("description", null, null);
    }
    if (p.state !== undefined && p.state !== row.state) {
      Object.assign(set, { state: p.state, ...projectDates(p.state, row, now) });
      log("state", row.state, p.state);
    }
    if (p.priority !== undefined && p.priority !== row.priority) {
      set.priority = p.priority;
      log("priority", row.priority, p.priority);
    }
    if (p.startDate !== undefined && p.startDate !== row.start_date) {
      set.start_date = p.startDate;
      log(
        "project_updated",
        `startDate ${row.start_date ?? "none"}`,
        `startDate ${p.startDate ?? "none"}`,
      );
    }
    if (p.targetDate !== undefined && p.targetDate !== row.target_date) {
      set.target_date = p.targetDate;
      log(
        "project_updated",
        `targetDate ${row.target_date ?? "none"}`,
        `targetDate ${p.targetDate ?? "none"}`,
      );
    }
    if (p.archived !== undefined && p.archived !== (row.archived_at !== null)) {
      set.archived_at = p.archived ? now : null;
      log("archived", String(!p.archived), String(p.archived));
    }
    let spacesChanged = false;
    if (p.otherSpaces !== undefined) {
      const before = (JSON.parse(row.spaces) as string[]).slice(1).sort().join(",");
      const mainId = getSpace(db, actor, row.space).id;
      setOtherSpaces(db, actor, row.id, mainId, p.otherSpaces);
      const after = [...new Set(p.otherSpaces)]
        .filter((k) => k !== row.space)
        .sort()
        .join(",");
      if (before !== after) {
        spacesChanged = true;
        log("project_updated", `spaces ${before || "none"}`, `spaces ${after || "none"}`);
      }
    }
    if (Object.keys(set).length || spacesChanged) {
      set.updated_at = now;
      const names = Object.keys(set);
      db.run(
        `UPDATE projects SET ${names.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`,
        ...names.map((c) => set[c] as Param),
        row.id,
      );
    }
  });
  return getProject(db, actor, key);
}

// ---------- milestones ----------

/**
 * A milestone and its project. `not_found` names the milestone, whether it does not exist or
 * belongs to a project the actor cannot see: the two must read the same.
 */
export function findMilestone(
  db: Db,
  actor: Actor,
  id: number,
): { id: number; name: string; project: { id: number; key: string; space: string } } {
  const m = db.get<{ name: string; project: string }>(
    "SELECT m.name, p.key AS project FROM milestones m JOIN projects p ON p.id = m.project_id WHERE m.id = ?",
    id,
  );
  const project = m && visibleProject(db, actor, m.project);
  if (!project) throw notFound(`Milestone ${id}`);
  return { id, name: m.name, project };
}

/** A milestone the actor may change. */
function writableMilestone(db: Db, actor: Actor, id: number) {
  const m = findMilestone(db, actor, id);
  assertWriteSpace(actor, m.project.space);
  return m;
}

function assertFreeName(db: Db, projectId: number, name: string, except = 0): void {
  if (
    db.get(
      "SELECT 1 FROM milestones WHERE project_id = ? AND name = ? AND id <> ?",
      projectId,
      name,
      except,
    )
  )
    throw conflict(`milestone: the project already has a milestone named "${name}"`);
}

export function createMilestone(
  db: Db,
  actor: Actor,
  projectKey: string,
  input: MilestoneInput,
): ProjectDetail {
  const m = parse(MilestoneInput, input);
  db.tx(() => {
    const p = getProjectRow(db, actor, projectKey);
    assertWriteSpace(actor, p.space);
    assertFreeName(db, p.id, m.name);
    const order =
      m.order ??
      (db.get<{ n: number }>(
        "SELECT coalesce(max(sort_order), -1) + 1 AS n FROM milestones WHERE project_id = ?",
        p.id,
      )?.n as number);
    const now = Date.now();
    db.run(
      `INSERT INTO milestones (project_id, name, description, sort_order, target_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      p.id,
      m.name,
      m.description,
      order,
      m.targetDate ?? null,
      now,
      now,
    );
    db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now, p.id);
  });
  return getProject(db, actor, projectKey);
}

export function updateMilestone(
  db: Db,
  actor: Actor,
  id: number,
  input: UpdateMilestoneInput,
): ProjectDetail {
  const m = parse(UpdateMilestoneInput, input);
  const key = db.tx(() => {
    const { project } = writableMilestone(db, actor, id);
    if (m.name !== undefined) assertFreeName(db, project.id, m.name, id);
    const set: Record<string, Param> = {};
    if (m.name !== undefined) set.name = m.name;
    if (m.description !== undefined) set.description = m.description;
    if (m.order !== undefined) set.sort_order = m.order;
    if (m.targetDate !== undefined) set.target_date = m.targetDate;
    const names = Object.keys(set);
    if (names.length) {
      const now = Date.now();
      db.run(
        `UPDATE milestones SET ${names.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`,
        ...names.map((c) => set[c] as Param),
        now,
        id,
      );
      db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now, project.id);
    }
    return project.key;
  });
  return getProject(db, actor, key);
}

/**
 * Deletes a milestone; its tickets keep their project and lose the milestone (logged on each).
 * The milestone belongs to the project, so whoever may change the project deletes it for every
 * ticket, those in spaces the actor cannot see included: nothing in the answer tells of them.
 */
export function deleteMilestone(db: Db, actor: Actor, id: number): ProjectDetail {
  const key = db.tx(() => {
    const { name, project } = writableMilestone(db, actor, id);
    const now = Date.now();
    const tickets = db.all<{ id: number }>("SELECT id FROM tickets WHERE milestone_id = ?", id);
    for (const t of tickets)
      logActivity(db, actor, {
        ticketId: t.id,
        projectId: project.id,
        kind: "milestone",
        old: name,
        at: now,
      });
    db.run(
      "UPDATE tickets SET milestone_id = NULL, updated_at = ? WHERE milestone_id = ?",
      now,
      id,
    );
    db.run("DELETE FROM milestones WHERE id = ?", id);
    db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now, project.id);
    return project.key;
  });
  return getProject(db, actor, key);
}
