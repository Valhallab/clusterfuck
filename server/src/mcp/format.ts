// What an agent reads: the views tools return as structured data, and their compact Markdown.
import { z } from "zod";
import { Activity } from "#shared/activity.ts";
import type { Comment } from "#shared/comments.ts";
import { type ActorRef, Priority, TicketState } from "#shared/common.ts";
import { type Milestone, ProjectDetail, type ProjectSummary } from "#shared/projects.ts";
import type { OwnerRequest } from "#shared/requests.ts";
import type { SearchHit } from "#shared/search.ts";
import { TicketDetail } from "#shared/tickets.ts";

/** Longest list line, in characters. */
export const LINE_MAX = 160;

/** Cuts a text over `max` characters and says how much was left out. */
export function cut(text: string, max: number | undefined): string {
  if (max === undefined || text.length <= max) return text;
  return `${text.slice(0, max)}… [+${text.length - max} chars]`;
}

/** One line, at most `max` characters, ending with … when shortened. */
export function oneLine(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/** '2026-12-20T10:04:05.000Z' -> '2026-12-20 10:04'. */
const when = (iso: string) => `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
const day = (iso: string) => iso.slice(0, 10);

const who = (a: ActorRef, label: string | null) => (label ? `${a.name} (${label})` : a.name);

/** Words joined by single spaces, empty parts dropped. */
const words = (...parts: (string | null | false | undefined)[]) =>
  parts.filter((p): p is string => typeof p === "string" && p !== "").join(" ");

// ---------- tickets in lists ----------

/** A ticket in a list: priority and project only when set, title cut to keep its line short. */
export const ListRow = z.object({
  key: z.string(),
  state: TicketState,
  priority: Priority.optional(),
  project: z.string().optional(),
  title: z.string(),
});
type ListRow = z.infer<typeof ListRow>;

type RowSource = {
  key: string;
  state: TicketState;
  priority?: Priority;
  project?: string | null;
  title: string;
};

const rowHead = (r: Omit<ListRow, "title">) => words(r.key, r.state, r.priority, r.project);

export function listRow(r: RowSource): ListRow {
  const row: ListRow = { key: r.key, state: r.state, title: "" };
  if (r.priority && r.priority !== "none") row.priority = r.priority;
  if (r.project) row.project = r.project;
  row.title = oneLine(r.title, LINE_MAX - rowHead(row).length - 1);
  return row;
}

/** `NV-12 in_progress high P-NV-3 Title`, at most LINE_MAX characters. */
const rowLine = (r: ListRow) => `${rowHead(r)} ${r.title}`;

export const ticketLine = (r: RowSource) => rowLine(listRow(r));

export function ticketLines(items: readonly ListRow[], nextCursor: string | undefined): string {
  if (items.length === 0) return "No tickets.";
  const lines = items.map(rowLine);
  if (nextCursor) lines.push(`More: cursor ${nextCursor}`);
  return lines.join("\n");
}

export function hitLines(hits: readonly SearchHit[]): string {
  if (hits.length === 0) return "No match.";
  return hits
    .map((h) => {
      const head = `${h.key} ${h.state} ${h.title}`;
      return oneLine(h.snippet ? `${head} — ${h.snippet}` : head, LINE_MAX);
    })
    .join("\n");
}

// ---------- projects, requests, comments, activity ----------

const progress = (p: { done: number; total: number }) => `${p.done}/${p.total}`;

export function projectLine(p: ProjectSummary): string {
  const head = words(p.key, p.state, p.priority !== "none" && p.priority, progress(p.progress));
  const tail = p.targetDate ? ` · target ${p.targetDate}` : "";
  return `${head} ${oneLine(p.name, LINE_MAX - head.length - tail.length - 1)}${tail}`;
}

export function milestoneLine(m: Pick<Milestone, "id" | "name" | "progress" | "targetDate">) {
  return words(
    `#${m.id}`,
    oneLine(m.name, 100),
    progress(m.progress),
    m.targetDate && `target ${m.targetDate}`,
  );
}

const REQUEST_TEXT_MAX = 300;

export function requestLine(r: OwnerRequest): string {
  const head = `#${r.id} ${r.ticket} ${r.state}`;
  const choices = r.choices ? ` [${r.choices.join(" | ")}]` : "";
  const answer = r.answer
    ? ` → ${[r.answer.choice, r.answer.text && oneLine(r.answer.text, REQUEST_TEXT_MAX)].filter(Boolean).join(": ")}`
    : "";
  return `${head}: ${oneLine(r.question, REQUEST_TEXT_MAX)}${choices}${answer} — ${who(r.askedBy, r.askedLabel)}, ${day(r.askedAt)}`;
}

const commentBlock = (c: Comment) =>
  `**#${c.id} ${who(c.author, c.authorLabel)}, ${when(c.createdAt)}**\n${c.body}`;

/** The comments section: all of them, or the last ones with the total. */
function commentLines(comments: readonly Comment[], total: number): string[] {
  const shown = comments.length;
  if (shown === 0) return total > 0 ? ["", `${total} comments not shown.`] : [];
  const title = shown === total ? `Comments (${shown})` : `Comments (last ${shown} of ${total})`;
  return section(title, comments.map(commentBlock));
}

function activityLine(a: Activity): string {
  const change =
    a.old !== null || a.new !== null
      ? `: ${oneLine(`${a.old ?? "–"} → ${a.new ?? "–"}`, 120)}`
      : "";
  return `${when(a.at)} ${who(a.actor, a.actorLabel)} ${a.kind}${change}`;
}

function section(title: string, body: string[]): string[] {
  return body.length ? ["", `## ${title}`, ...body] : [];
}

// ---------- one ticket, one project ----------

export const TicketView = TicketDetail.extend({
  commentCount: z.number(),
  activity: z.array(Activity).optional(),
});
type TicketView = z.infer<typeof TicketView>;

/** The ticket as Markdown; long texts are already cut in `t` when the caller asked. */
export function ticketText(t: TicketView): string {
  const props = [
    words(t.state, t.priority !== "none" && t.priority),
    t.project && `project ${t.project.key} ${t.project.name}`,
    t.milestone && `milestone #${t.milestone.id} ${t.milestone.name}`,
    t.parent && `parent ${t.parent.key}`,
    t.assignee && `assignee ${t.assignee.name} (#${t.assignee.id})`,
    t.labels.length > 0 && `labels ${t.labels.join(", ")}`,
    t.gitBranch && `branch ${t.gitBranch}`,
    t.dueDate && `due ${t.dueDate}`,
    t.archivedAt && `archived ${day(t.archivedAt)}`,
  ].filter(Boolean);
  const dates = [
    `created ${day(t.createdAt)} by ${t.createdBy.name}`,
    `updated ${day(t.updatedAt)}`,
    t.startedAt && `started ${day(t.startedAt)}`,
    t.completedAt && `done ${day(t.completedAt)}`,
    t.canceledAt && `canceled ${day(t.canceledAt)}`,
  ].filter(Boolean);
  return [
    `# ${t.key} ${t.title}`,
    props.join(" · "),
    dates.join(" · "),
    ...section("Description", t.description ? [t.description] : []),
    ...section("Agent notes", t.agentNotes ? [t.agentNotes] : []),
    ...section(
      "Links",
      t.links.map((l) => `- #${l.id} ${l.kind} ${ticketLine(l.ticket)}`),
    ),
    ...section(
      "Children",
      t.children.map((c) => `- ${ticketLine(c)}`),
    ),
    ...section(
      "Attachments",
      t.attachments.map(
        (a) => `- #${a.id} [${a.title}](${a.url})${a.subtitle ? ` ${a.subtitle}` : ""}`,
      ),
    ),
    ...section(
      "Requests",
      t.requests.map((r) => `- ${requestLine(r)}`),
    ),
    ...commentLines(t.comments, t.commentCount),
    ...section("Activity", (t.activity ?? []).map(activityLine)),
  ].join("\n");
}

export const ProjectView = ProjectDetail.extend({ commentCount: z.number() });
type ProjectView = z.infer<typeof ProjectView>;

export function projectText(p: ProjectView): string {
  return [
    `# ${p.key} ${p.name}`,
    words(
      p.state,
      p.priority !== "none" && p.priority,
      `${progress(p.progress)} done`,
      `spaces ${p.spaces.join(",")}`,
      p.startDate && `start ${p.startDate}`,
      p.targetDate && `target ${p.targetDate}`,
      p.archivedAt && `archived ${day(p.archivedAt)}`,
    ),
    ...(p.summary ? [p.summary] : []),
    ...section("Content", p.content ? [p.content] : []),
    ...section(
      "Milestones",
      p.milestones.map((m) => `- ${milestoneLine(m)}`),
    ),
    ...commentLines(p.comments, p.commentCount),
  ].join("\n");
}
