// Import of a Linear export (see the export README): replayable, local files only, no network.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { OPEN_STATES, type Priority, type TicketState } from "#shared/common.ts";
import type { ProjectState } from "#shared/projects.ts";
import type { Db } from "../db/db.ts";
import { countLinearUrls, type MentionMaps, rewriteText, splitAgentNotes } from "./text.ts";

// ---------- export shape (only what is read; everything else is ignored) ----------

const Ref = z.looseObject({ id: z.string() });
const Team = z.looseObject({ id: z.string(), key: z.string(), name: z.string() });
const LComment = z.looseObject({
  id: z.string(),
  body: z.string(),
  createdAt: z.string(),
  updatedAt: z.string().nullish(),
  replies: z.array(z.unknown()).nullish(),
});
const Issue = z.looseObject({
  id: z.string(),
  identifier: z.string().regex(/^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]*$/),
  title: z.string(),
  description: z.string().nullish(),
  status: z.string(),
  statusType: z.string(),
  priority: z.string(),
  team: Team,
  project: Ref.nullish(),
  projectMilestone: Ref.nullish(),
  dueDate: z.string().nullish(),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullish(),
  completedAt: z.string().nullish(),
  canceledAt: z.string().nullish(),
  archivedAt: z.string().nullish(),
  trashed: z.boolean().nullish(),
  labels: z.array(z.looseObject({ name: z.string() })),
  parentIssue: z.looseObject({ identifier: z.string() }).nullish(),
  relations: z.array(
    z.looseObject({
      relationType: z.string(),
      direction: z.string(),
      issue: z.looseObject({ identifier: z.string() }),
    }),
  ),
  stateHistory: z.array(
    z.looseObject({
      state: z.looseObject({ id: z.string(), name: z.string(), stateType: z.string() }),
      startedAt: z.string(),
    }),
  ),
  attachments: z
    .array(
      z.looseObject({
        id: z.string(),
        createdAt: z.string(),
        title: z.string(),
        subtitle: z.string().nullish(),
        url: z.string(),
      }),
    )
    .nullish(),
  comments: z.array(LComment),
  gitBranchName: z.string().nullish(),
});
const Milestone = z.looseObject({
  id: z.string(),
  name: z.string(),
  description: z.string().nullish(),
  targetDate: z.string().nullish(),
});
const Project = z.looseObject({
  id: z.string(),
  identifier: z.string().regex(/^P-[A-Z][A-Z0-9]{1,9}-[1-9][0-9]*$/),
  name: z.string(),
  description: z.string().nullish(),
  content: z.string().nullish(),
  statusType: z.string(),
  priority: z.string(),
  url: z.string().nullish(),
  leadTeam: Team.nullish(),
  teams: z.array(Team),
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullish(),
  completedAt: z.string().nullish(),
  canceledAt: z.string().nullish(),
  archivedAt: z.string().nullish(),
  trashed: z.boolean().nullish(),
  startDate: z.string().nullish(),
  targetDate: z.string().nullish(),
  milestones: z.array(Milestone),
  comments: z.array(LComment),
});
const LabelDef = z.looseObject({
  name: z.string(),
  description: z.string().nullish(),
  color: z.string(),
  isGroup: z.boolean().nullish(),
});

export type LinearExport = {
  issues: z.infer<typeof Issue>[];
  projects: z.infer<typeof Project>[];
  labels: z.infer<typeof LabelDef>[];
};

/** Reads `issues-*.json`, `projects.json` and `labels.json` from the given folder only. */
export function readExport(dir: string): LinearExport {
  const read = (file: string): unknown => JSON.parse(readFileSync(join(dir, file), "utf8"));
  const pages = readdirSync(dir)
    .filter((f) => /^issues-\d+\.json$/.test(f))
    .sort();
  if (pages.length === 0)
    throw new Error(`No issues-*.json in ${dir}: give the folder of the Linear export.`);
  const issues = pages.flatMap((f) => z.object({ issues: z.array(Issue) }).parse(read(f)).issues);
  const projects = z.object({ projects: z.array(Project) }).parse(read("projects.json")).projects;
  const labels = z.object({ labels: z.array(LabelDef) }).parse(read("labels.json")).labels;
  return { issues, projects, labels };
}

// ---------- mappings ----------

export type ImportOptions = {
  /**
   * The Linear label meaning "waits for a decision", if there is one: it is not imported as a
   * label, the open tickets carrying it get an open request to the owner instead.
   */
  decisionLabel?: string;
  /** The question of those requests. */
  decisionQuestion?: string;
};
export const LINEAR_ACTOR = "Linear";

const ms = (iso: string | null | undefined): number | null => (iso ? Date.parse(iso) : null);

export function mapState(statusType: string, status: string): TicketState | null {
  switch (statusType) {
    case "backlog":
      return "backlog";
    case "unstarted":
    case "triage":
      return "todo";
    case "started":
      return /^in review$/i.test(status) ? "in_review" : "in_progress";
    case "completed":
      return "done";
    case "canceled":
      return "canceled";
    case "duplicate":
      return "duplicate";
    default:
      return null;
  }
}

export function mapPriority(p: string): Priority | null {
  const v = p.toLowerCase();
  if (v === "no priority" || v === "none") return "none";
  return (["low", "medium", "high", "urgent"] as const).find((x) => x === v) ?? null;
}

function mapProjectState(t: string): ProjectState | null {
  return (
    ({
      planned: "planned",
      backlog: "planned",
      started: "in_progress",
      completed: "completed",
      canceled: "canceled",
    }[t] as ProjectState | undefined) ?? null
  );
}

// ---------- report ----------

export type ImportReport = {
  tickets: {
    total: number;
    bySpace: Record<string, Record<string, number>>;
    maxNumber: Record<string, number>;
    archived: number;
    subTickets: number;
  };
  projects: number;
  milestones: number;
  labels: number;
  links: {
    blocks: number;
    duplicate: number;
    related: number;
    seenOnOneSideOnly: { blocks: number; duplicate: number; related: number };
  };
  comments: { tickets: number; projects: number };
  attachments: number;
  activity: { created: number; state: number; comment: number; request_opened: number };
  requestsCreated: number;
  notes: {
    split: number;
    withoutBlock: number;
    unsplit: string[];
    extraBlocks: { ticket: string; titles: string[] }[];
    textAfterBlock: string[];
  };
  linearUrlsLeft: { count: number; where: string[] };
  /** Rows written by this run, per table (0 everywhere on a replay without changes). */
  changes: Record<string, number>;
  ignored: { what: string; reason: string }[];
  /** In the database and linked to Linear, but no longer in this export (left untouched). */
  notInExport: string[];
};

// ---------- import ----------

/**
 * Imports (or updates) the export into the database, in one transaction. Rows are matched by
 * their Linear id (tickets, projects, milestones, comments, attachment), label name, link pair or
 * activity import key. Fields that come from Linear are refreshed; what was created in
 * Clusterfuck (tickets, comments, labels, links, assignees, answered requests) is never touched.
 */
export function importLinear(
  db: Db,
  data: LinearExport,
  {
    decisionLabel,
    decisionQuestion = "Decision needed (ticket imported from Linear)",
  }: ImportOptions = {},
): ImportReport {
  const now = Date.now();
  const report: ImportReport = {
    tickets: { total: 0, bySpace: {}, maxNumber: {}, archived: 0, subTickets: 0 },
    projects: 0,
    milestones: 0,
    labels: 0,
    links: {
      blocks: 0,
      duplicate: 0,
      related: 0,
      seenOnOneSideOnly: { blocks: 0, duplicate: 0, related: 0 },
    },
    comments: { tickets: 0, projects: 0 },
    attachments: 0,
    activity: { created: 0, state: 0, comment: 0, request_opened: 0 },
    requestsCreated: 0,
    notes: { split: 0, withoutBlock: 0, unsplit: [], extraBlocks: [], textAfterBlock: [] },
    linearUrlsLeft: { count: 0, where: [] },
    changes: {},
    ignored: [],
    notInExport: [],
  };
  const changed = (table: string, n: number) => {
    report.changes[table] = (report.changes[table] ?? 0) + n;
  };
  const ignore = (what: string, reason: string) => report.ignored.push({ what, reason });
  const text = (where: string, value: string | null | undefined): string => {
    const out = rewriteText(value ?? "", maps);
    const left = countLinearUrls(out);
    if (left) {
      report.linearUrlsLeft.count += left;
      report.linearUrlsLeft.where.push(where);
    }
    return out;
  };

  const maps: MentionMaps = { projectById: new Map(), projectByUrl: new Map() };
  for (const p of data.projects) {
    maps.projectById.set(p.id, p.identifier);
    if (p.url)
      maps.projectByUrl.set(
        p.url.split(/[?#]/)[0]?.replace(/\/overview$/, "") ?? p.url,
        p.identifier,
      );
  }

  db.tx(() => {
    // Actor: everything in Linear was written by one account; it all becomes "Linear".
    const actorId =
      db.get<{ id: number }>(
        "SELECT id FROM actors WHERE kind = 'system' AND name = ?",
        LINEAR_ACTOR,
      )?.id ??
      db.run(
        "INSERT INTO actors (kind, name, created_at) VALUES ('system', ?, ?)",
        LINEAR_ACTOR,
        now,
      ).lastId;

    // Spaces from the teams seen anywhere.
    const teams = new Map<string, string>();
    for (const i of data.issues) teams.set(i.team.key, i.team.name);
    for (const p of data.projects) for (const t of p.teams) teams.set(t.key, t.name);
    const spaceId = new Map<string, number>();
    for (const [key, name] of teams) {
      changed(
        "spaces",
        db.run(
          "INSERT OR IGNORE INTO spaces (key, name, created_at) VALUES (?, ?, ?)",
          key,
          name,
          now,
        ).changes,
      );
      spaceId.set(
        key,
        (db.get<{ id: number }>("SELECT id FROM spaces WHERE key = ?", key) as { id: number }).id,
      );
    }

    // Labels (by name), except the decision label which becomes requests.
    for (const l of data.labels) {
      if (l.isGroup) {
        ignore(`label "${l.name}"`, "label group, no tickets of its own");
        continue;
      }
      if (l.name === decisionLabel) {
        ignore(
          `label "${decisionLabel}"`,
          "not imported as a label: open tickets carrying it get an open request to the owner",
        );
        continue;
      }
      const color = /^#[0-9A-Fa-f]{6}$/.test(l.color) ? l.color.toUpperCase() : "#95A2B3";
      const t = now;
      changed(
        "labels",
        db.run(
          `INSERT INTO labels (name, description, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (name) DO UPDATE SET description = excluded.description, color = excluded.color,
             updated_at = excluded.updated_at
           WHERE description IS NOT excluded.description OR color IS NOT excluded.color`,
          l.name,
          l.description ?? "",
          color,
          t,
          t,
        ).changes,
      );
      report.labels++;
    }

    // Projects, their other spaces, milestones and comments.
    const projectId = new Map<string, number>();
    const milestoneId = new Map<string, number>();
    for (const p of data.projects) {
      const where = p.identifier;
      if (p.trashed) {
        ignore(`project ${where}`, "deleted in Linear");
        continue;
      }
      const state = mapProjectState(p.statusType);
      const priority = mapPriority(p.priority);
      const main = p.leadTeam?.key ?? p.teams[0]?.key ?? (p.identifier.split("-")[1] as string);
      if (!state || !priority || !spaceId.has(main)) {
        ignore(
          `project ${where}`,
          `unknown state "${p.statusType}", priority "${p.priority}" or space ${main}`,
        );
        continue;
      }
      const taken = db.get<{ linear_id: string | null }>(
        "SELECT linear_id FROM projects WHERE key = ?",
        p.identifier,
      );
      if (taken && taken.linear_id !== p.id) {
        ignore(`project ${where}`, "identifier already used by a project created in Clusterfuck");
        continue;
      }
      const values = [
        Number(p.identifier.split("-")[2]),
        p.identifier,
        spaceId.get(main) as number,
        p.name,
        text(`${where} summary`, p.description),
        text(`${where} content`, p.content),
        state,
        priority,
        p.startDate ?? null,
        p.targetDate ?? null,
        ms(p.createdAt),
        ms(p.updatedAt),
        ms(p.startedAt),
        ms(p.completedAt),
        ms(p.canceledAt),
        ms(p.archivedAt),
        actorId,
        p.id,
      ];
      changed(
        "projects",
        db.run(
          `INSERT INTO projects (number, key, space_id, name, summary, content, state, priority, start_date,
             target_date, created_at, updated_at, started_at, completed_at, canceled_at, archived_at,
             created_by, linear_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (linear_id) DO UPDATE SET space_id = excluded.space_id, name = excluded.name,
             summary = excluded.summary, content = excluded.content, state = excluded.state,
             priority = excluded.priority, start_date = excluded.start_date, target_date = excluded.target_date,
             created_at = excluded.created_at, updated_at = max(updated_at, excluded.updated_at), started_at = excluded.started_at,
             completed_at = excluded.completed_at, canceled_at = excluded.canceled_at,
             archived_at = excluded.archived_at
           WHERE (space_id, name, summary, content, state, priority, start_date, target_date, created_at,
             started_at, completed_at, canceled_at, archived_at)
             IS NOT (excluded.space_id, excluded.name, excluded.summary, excluded.content, excluded.state,
             excluded.priority, excluded.start_date, excluded.target_date, excluded.created_at,
             excluded.started_at, excluded.completed_at, excluded.canceled_at,
             excluded.archived_at)
             OR excluded.updated_at > updated_at`,
          ...values,
        ).changes,
      );
      const pid = (
        db.get<{ id: number }>("SELECT id FROM projects WHERE linear_id = ?", p.id) as {
          id: number;
        }
      ).id;
      projectId.set(p.id, pid);
      report.projects++;
      for (const t of p.teams)
        if (t.key !== main)
          changed(
            "project_spaces",
            db.run(
              "INSERT OR IGNORE INTO project_spaces (project_id, space_id) VALUES (?, ?)",
              pid,
              spaceId.get(t.key) as number,
            ).changes,
          );
      for (const [order, m] of p.milestones.entries()) {
        changed(
          "milestones",
          db.run(
            `INSERT INTO milestones (project_id, name, description, sort_order, target_date, created_at, updated_at, linear_id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (linear_id) DO UPDATE SET name = excluded.name, description = excluded.description,
               sort_order = excluded.sort_order, target_date = excluded.target_date
             WHERE (name, description, sort_order, target_date)
               IS NOT (excluded.name, excluded.description, excluded.sort_order, excluded.target_date)`,
            pid,
            m.name,
            text(`${where} milestone`, m.description),
            order,
            m.targetDate ?? null,
            ms(p.createdAt),
            ms(p.createdAt),
            m.id,
          ).changes,
        );
        milestoneId.set(
          m.id,
          (
            db.get<{ id: number }>("SELECT id FROM milestones WHERE linear_id = ?", m.id) as {
              id: number;
            }
          ).id,
        );
        report.milestones++;
      }
      for (const c of p.comments) {
        changed(
          "comments",
          upsertComment(db, { projectId: pid }, c, text(`${where} comment`, c.body), actorId),
        );
        report.comments.projects++;
      }
    }

    // Tickets.
    const ticketId = new Map<string, number>(); // identifier -> id
    const accepted: z.infer<typeof Issue>[] = [];
    for (const i of data.issues) {
      const where = i.identifier;
      const state = mapState(i.statusType, i.status);
      const priority = mapPriority(i.priority);
      const [space, num] = i.identifier.split("-") as [string, string];
      if (i.trashed) {
        ignore(`ticket ${where}`, "deleted in Linear");
        continue;
      }
      if (!state || !priority) {
        ignore(`ticket ${where}`, `unknown state "${i.statusType}" or priority "${i.priority}"`);
        continue;
      }
      if (space !== i.team.key) {
        ignore(`ticket ${where}`, `identifier does not match its team ${i.team.key}`);
        continue;
      }
      const taken = db.get<{ linear_id: string | null }>(
        "SELECT t.linear_id FROM tickets t JOIN spaces s ON s.id = t.space_id WHERE s.key = ? AND t.number = ?",
        space,
        Number(num),
      );
      if (taken && taken.linear_id !== i.id) {
        ignore(`ticket ${where}`, "identifier already used by a ticket created in Clusterfuck");
        continue;
      }
      const notes = splitAgentNotes(text(where, i.description));
      if (notes.status === "split") report.notes.split++;
      else if (notes.status === "none") report.notes.withoutBlock++;
      else report.notes.unsplit.push(where);
      if (notes.extraBlocks.length)
        report.notes.extraBlocks.push({ ticket: where, titles: notes.extraBlocks });
      if (notes.textAfter) report.notes.textAfterBlock.push(where);

      const project = i.project ? (projectId.get(i.project.id) ?? null) : null;
      if (i.project && project === null)
        ignore(`project of ${where}`, "project not imported; ticket kept without project");
      const milestone = i.projectMilestone
        ? (milestoneId.get(i.projectMilestone.id) ?? null)
        : null;
      if (i.projectMilestone && milestone === null)
        ignore(`milestone of ${where}`, "milestone not imported; ticket kept without milestone");

      changed(
        "tickets",
        db.run(
          `INSERT INTO tickets (space_id, number, title, description, agent_notes, state, priority, project_id,
             milestone_id, git_branch, due_date, created_at, updated_at, started_at, completed_at, canceled_at,
             archived_at, created_by, linear_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (linear_id) DO UPDATE SET title = excluded.title, description = excluded.description,
             agent_notes = excluded.agent_notes, state = excluded.state, priority = excluded.priority,
             project_id = excluded.project_id, milestone_id = excluded.milestone_id,
             git_branch = excluded.git_branch, due_date = excluded.due_date, created_at = excluded.created_at,
             updated_at = max(updated_at, excluded.updated_at), started_at = excluded.started_at,
             completed_at = excluded.completed_at, canceled_at = excluded.canceled_at,
             archived_at = excluded.archived_at
           WHERE (title, description, agent_notes, state, priority, project_id, milestone_id, git_branch,
             due_date, created_at, started_at, completed_at, canceled_at, archived_at)
             IS NOT (excluded.title, excluded.description, excluded.agent_notes, excluded.state,
             excluded.priority, excluded.project_id, excluded.milestone_id, excluded.git_branch,
             excluded.due_date, excluded.created_at, excluded.started_at,
             excluded.completed_at, excluded.canceled_at, excluded.archived_at)
             OR excluded.updated_at > updated_at`,
          spaceId.get(space) as number,
          Number(num),
          i.title,
          notes.description,
          notes.agentNotes,
          state,
          priority,
          project,
          milestone,
          i.gitBranchName ?? null,
          i.dueDate ?? null,
          ms(i.createdAt),
          ms(i.updatedAt),
          ms(i.startedAt),
          ms(i.completedAt),
          ms(i.canceledAt),
          ms(i.archivedAt),
          actorId,
          i.id,
        ).changes,
      );
      const id = (
        db.get<{ id: number }>("SELECT id FROM tickets WHERE linear_id = ?", i.id) as { id: number }
      ).id;
      ticketId.set(i.identifier, id);
      accepted.push(i);
      report.tickets.bySpace[space] ??= {};
      const bySpace = report.tickets.bySpace[space];
      bySpace[state] = (bySpace[state] ?? 0) + 1;
      report.tickets.total++;
      if (i.archivedAt) report.tickets.archived++;
    }

    // Counters: the highest number ever used in Linear (ignored tickets included), never lowered.
    for (const i of data.issues) {
      const [space, num] = i.identifier.split("-") as [string, string];
      if (spaceId.has(space))
        report.tickets.maxNumber[space] = Math.max(
          report.tickets.maxNumber[space] ?? 0,
          Number(num),
        );
    }
    for (const [space, max] of Object.entries(report.tickets.maxNumber))
      changed(
        "spaces",
        db.run(
          "UPDATE spaces SET last_number = ? WHERE key = ? AND last_number < ?",
          max,
          space,
          max,
        ).changes,
      );

    // Parents, labels, links, attachment, comments, activity, requests: need every ticket first.
    const labelId = new Map(
      db
        .all<{ id: number; name: string }>("SELECT id, name FROM labels")
        .map((l) => [l.name, l.id]),
    );
    const links = new Map<
      string,
      { kind: "blocks" | "duplicate" | "related"; from: string; to: string; sides: Set<string> }
    >();
    for (const i of accepted) {
      const id = ticketId.get(i.identifier) as number;
      const where = i.identifier;
      const state = mapState(i.statusType, i.status) as TicketState;

      const parent = i.parentIssue ? (ticketId.get(i.parentIssue.identifier) ?? null) : null;
      if (i.parentIssue && parent === null)
        ignore(`parent of ${where}`, `${i.parentIssue.identifier} not in the export`);
      if (parent !== null) report.tickets.subTickets++;
      changed(
        "tickets",
        db.run(
          "UPDATE tickets SET parent_id = ? WHERE id = ? AND parent_id IS NOT ?",
          parent,
          id,
          parent,
        ).changes,
      );

      for (const l of i.labels) {
        if (l.name === decisionLabel) continue;
        const lid = labelId.get(l.name);
        if (lid === undefined) {
          ignore(`label "${l.name}" on ${where}`, "label not in labels.json");
          continue;
        }
        changed(
          "ticket_labels",
          db.run("INSERT OR IGNORE INTO ticket_labels (ticket_id, label_id) VALUES (?, ?)", id, lid)
            .changes,
        );
      }

      for (const r of i.relations) {
        const other = r.issue.identifier;
        let link: { kind: "blocks" | "duplicate" | "related"; from: string; to: string } | null =
          null;
        if (r.relationType === "blocks") link = { kind: "blocks", from: where, to: other };
        else if (r.relationType === "blockedBy") link = { kind: "blocks", from: other, to: where };
        else if (r.relationType === "duplicate")
          link =
            r.direction === "inbound"
              ? { kind: "duplicate", from: other, to: where }
              : { kind: "duplicate", from: where, to: other };
        else if (r.relationType === "related") {
          const [a, b] = [where, other].sort();
          link = { kind: "related", from: a as string, to: b as string };
        } else ignore(`relation ${r.relationType} on ${where}`, "unknown relation type");
        if (!link) continue;
        const key = `${link.kind} ${link.from} ${link.to}`;
        const seen = links.get(key) ?? { ...link, sides: new Set<string>() };
        seen.sides.add(where);
        links.set(key, seen);
      }

      for (const a of i.attachments ?? []) {
        if (!a.url.startsWith("https://")) {
          ignore(`attachment of ${where}`, "address is not https");
          continue;
        }
        changed(
          "attachments",
          db.run(
            `INSERT INTO attachments (ticket_id, title, subtitle, url, actor_id, created_at, linear_id)
             VALUES (?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (linear_id) DO UPDATE SET title = excluded.title, subtitle = excluded.subtitle, url = excluded.url
             WHERE (title, subtitle, url) IS NOT (excluded.title, excluded.subtitle, excluded.url)`,
            id,
            a.title,
            a.subtitle ?? "",
            a.url,
            actorId,
            ms(a.createdAt),
            a.id,
          ).changes,
        );
        report.attachments++;
      }

      // Activity: creation, then each state change of the history, at their dates.
      const history = i.stateHistory
        .map((h) => ({
          at: ms(h.startedAt) as number,
          state: mapState(h.state.stateType, h.state.name),
        }))
        .sort((a, b) => a.at - b.at);
      const activity = (
        kind: string,
        at: number,
        importKey: string,
        old: string | null,
        value: string | null,
      ) => {
        const n = db.run(
          `INSERT OR IGNORE INTO activity (ticket_id, actor_id, at, kind, old_value, new_value, import_key)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          id,
          actorId,
          at,
          kind,
          old,
          value,
          importKey,
        ).changes;
        changed("activity", n);
        report.activity[kind as keyof ImportReport["activity"]] += 1;
      };
      activity(
        "created",
        ms(i.createdAt) as number,
        `linear:created:${i.id}`,
        null,
        history[0]?.state ?? state,
      );
      for (let k = 1; k < history.length; k++) {
        const h = history[k] as (typeof history)[number];
        activity(
          "state",
          h.at,
          `linear:state:${i.id}:${h.at}`,
          history[k - 1]?.state ?? null,
          h.state,
        );
      }

      for (const c of i.comments) {
        if (c.replies?.length)
          ignore(`replies to a comment on ${where}`, "no reply threads in Clusterfuck");
        changed(
          "comments",
          upsertComment(db, { ticketId: id }, c, text(`${where} comment`, c.body), actorId),
        );
        report.comments.tickets++;
        const cid = (
          db.get<{ id: number }>("SELECT id FROM comments WHERE linear_id = ?", c.id) as {
            id: number;
          }
        ).id;
        activity("comment", ms(c.createdAt) as number, `linear:comment:${c.id}`, null, String(cid));
      }

      // Open tickets waiting for a decision get an open request (once: an answer is never reopened).
      if (
        i.labels.some((l) => l.name === decisionLabel) &&
        (OPEN_STATES as readonly string[]).includes(state)
      ) {
        const n = db.run(
          `INSERT OR IGNORE INTO owner_requests (ticket_id, question, state, asked_by, asked_at, import_key)
           VALUES (?, ?, 'open', ?, ?, ?)`,
          id,
          decisionQuestion,
          actorId,
          now,
          `linear:decision:${i.id}`,
        ).changes;
        changed("owner_requests", n);
        report.requestsCreated += n;
        activity("request_opened", now, `linear:decision:${i.id}`, null, decisionQuestion);
      } else if (i.labels.some((l) => l.name === decisionLabel))
        ignore(`label "${decisionLabel}" on ${where}`, `ticket is ${state}: no request opened`);
    }

    // Links: union of both sides, one row per link.
    for (const l of links.values()) {
      const from = ticketId.get(l.from);
      const to = ticketId.get(l.to);
      if (from === undefined || to === undefined) {
        ignore(`link ${l.kind} ${l.from} ${l.to}`, "a ticket of the link is not in the export");
        continue;
      }
      report.links[l.kind]++;
      if (l.sides.size < 2) report.links.seenOnOneSideOnly[l.kind]++;
      const [a, b] = l.kind === "related" ? [Math.min(from, to), Math.max(from, to)] : [from, to];
      const created = Math.max(
        ...[l.from, l.to].map(
          (k) => ms(data.issues.find((x) => x.identifier === k)?.createdAt) ?? 0,
        ),
      );
      changed(
        "ticket_links",
        db.run(
          "INSERT OR IGNORE INTO ticket_links (kind, from_id, to_id, created_at, created_by) VALUES (?, ?, ?, ?, ?)",
          l.kind,
          a,
          b,
          created,
          actorId,
        ).changes,
      );
    }

    // Linked to Linear in the database, missing from this export: reported, left alone.
    const exported = new Set(data.issues.map((i) => i.id));
    for (const r of db.all<{ key: string; linear_id: string }>(
      `SELECT s.key || '-' || t.number AS key, t.linear_id FROM tickets t JOIN spaces s ON s.id = t.space_id
       WHERE t.linear_id IS NOT NULL ORDER BY t.id`,
    ))
      if (!exported.has(r.linear_id)) report.notInExport.push(r.key);
  });
  return report;
}

function upsertComment(
  db: Db,
  target: { ticketId?: number; projectId?: number },
  c: z.infer<typeof LComment>,
  body: string,
  actorId: number,
): number {
  return db.run(
    `INSERT INTO comments (ticket_id, project_id, body, actor_id, created_at, updated_at, linear_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (linear_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at
     WHERE (body, updated_at) IS NOT (excluded.body, excluded.updated_at)`,
    target.ticketId ?? null,
    target.projectId ?? null,
    body,
    actorId,
    ms(c.createdAt),
    ms(c.updatedAt ?? c.createdAt),
    c.id,
  ).changes;
}

/** Hash of every row of every table (FTS internals excepted): equal before and after a no-op replay. */
export function contentHash(db: Db): string {
  const hash = createHash("sha256");
  const tables = db.all<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'tickets_fts%'
       AND name NOT LIKE 'sqlite_%' ORDER BY name`,
  );
  for (const { name } of tables) {
    hash.update(name);
    for (const row of db.all(`SELECT * FROM "${name.replaceAll('"', '""')}" ORDER BY 1, 2`))
      hash.update(JSON.stringify(row));
  }
  hash.update(JSON.stringify(db.all("SELECT rowid, * FROM tickets_fts ORDER BY rowid")));
  return hash.digest("hex");
}
