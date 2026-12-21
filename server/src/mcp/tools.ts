// The MCP tools: thin layers over the business functions. Inputs are checked here for shape
// only; the business functions validate sizes, meaning and rights, and name the wrong field.
import { z } from "zod";
import { expandStates, RequestList, SearchResult } from "#shared/api.ts";
import {
  ActorKind,
  Id,
  OPEN_STATES,
  PRIORITIES,
  Priority,
  ProjectKey,
  TICKET_STATES,
  TicketKey,
  TicketState,
} from "#shared/common.ts";
import { Milestone, ProjectState, ProjectSummary } from "#shared/projects.ts";
import { OwnerRequest, RequestState } from "#shared/requests.ts";
import { CreatedTickets, NewLinkKind, TicketDetail, TicketSort } from "#shared/tickets.ts";
import { CoreError, invalid, parse } from "../core/errors.ts";
import {
  addComment,
  addLink,
  askOwner,
  createMilestone,
  createProject,
  createTickets,
  deleteMilestone,
  getProject,
  getTicket,
  listActivity,
  listLabels,
  listProjects,
  listRequests,
  listSpaces,
  listTickets,
  removeLink,
  searchTickets,
  updateMilestone,
  updateProject,
  updateTicket,
  withdrawRequest,
} from "../core/index.ts";
import {
  cut,
  hitLines,
  ListRow,
  listRow,
  milestoneLine,
  oneLine,
  ProjectView,
  projectLine,
  projectText,
  requestLine,
  TicketView,
  ticketLine,
  ticketLines,
  ticketText,
} from "./format.ts";
import type { Tool } from "./server.ts";

// ---------- input fragments ----------

const text = z.string();
const names = z.array(z.string());
const Comments = z.enum(["none", "last", "all"]);
const LAST_COMMENTS = 3;
/** Lists the tool walks one call at a time stay short. */
const MAX_STEPS = 50;

/**
 * Runs one step of a tool; an `invalid` refusal then names the tool's own field first
 * (`milestones.1: name: must be at most 120 characters`).
 */
function under<T>(field: string, step: () => T): T {
  try {
    return step();
  } catch (error) {
    if (error instanceof CoreError && error.code === "invalid")
      throw invalid(`${field}: ${error.message}`);
    throw error;
  }
}

const ticketKey = (v: string) => under("key", () => parse(TicketKey, v));
const projectKey = (v: string) => under("key", () => parse(ProjectKey, v));

/** Every write tool takes `as`: the session label for this call (overrides X-Actor-Label). */
function tool<I extends z.ZodObject, O extends z.ZodType>(t: Tool<I, O>): Tool {
  const input = t.write ? t.input.extend({ as: text.optional() }) : t.input;
  return { ...t, input };
}

const lastComments = <T>(all: T[], mode: z.infer<typeof Comments> | undefined): T[] =>
  mode === "all" ? all : mode === "none" ? [] : all.slice(-LAST_COMMENTS);

// ---------- orient ----------

const CLOSED_STATES = TICKET_STATES.filter((s) => !(OPEN_STATES as readonly string[]).includes(s));

const Orientation = z.object({
  me: z.object({
    id: z.number(),
    kind: ActorKind,
    name: z.string(),
    label: z.string().nullable(),
    canWrite: z.boolean(),
    spaces: z.union([z.literal("all"), z.array(z.string())]),
  }),
  spaces: z.array(z.object({ key: z.string(), name: z.string(), open: z.number() })),
  states: z.array(z.string()),
  priorities: z.array(z.string()),
  labels: z.array(z.string()),
  projects: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      state: ProjectState,
      done: z.number(),
      total: z.number(),
      targetDate: z.string().nullable(),
    }),
  ),
  requests: z.array(z.object({ id: z.number(), ticket: z.string(), question: z.string() })),
});

const orient = tool({
  name: "orient",
  description:
    "Call first: who you are and your rights, spaces, states, labels, open projects (allProjects: all), your open requests.",
  input: z.strictObject({ allProjects: z.boolean().optional() }),
  output: Orientation,
  write: false,
  run({ db, actor }, q) {
    const projects = listProjects(
      db,
      actor,
      q.allProjects ? {} : { state: ["planned", "in_progress"] },
    );
    const data: z.infer<typeof Orientation> = {
      me: {
        id: actor.id,
        kind: actor.kind,
        name: actor.name,
        label: actor.label,
        canWrite: actor.canWrite,
        spaces: actor.spaces === "all" ? "all" : [...actor.spaces],
      },
      spaces: listSpaces(db, actor).map((s) => ({ key: s.key, name: s.name, open: s.openCount })),
      states: [...TICKET_STATES],
      priorities: [...PRIORITIES],
      labels: listLabels(db, actor).map((l) => l.name),
      projects: projects.map((p) => ({
        key: p.key,
        name: p.name,
        state: p.state,
        done: p.progress.done,
        total: p.progress.total,
        targetDate: p.targetDate,
      })),
      requests: listRequests(db, actor, { askedBy: actor.id, limit: 20 }).map((r) => ({
        id: r.id,
        ticket: r.ticket,
        question: oneLine(r.question, 120),
      })),
    };
    const { me } = data;
    const text = [
      `You: ${me.name} (${me.kind} #${me.id})${me.label ? `, label "${me.label}"` : ""}, ${me.canWrite ? "read and write" : "read only"}, spaces ${me.spaces === "all" ? "all" : me.spaces.join(",")}`,
      `Spaces: ${data.spaces.map((s) => `${s.key} ${s.name} (${s.open} open)`).join(", ")}`,
      `States: ${OPEN_STATES.join(", ")} (open); ${CLOSED_STATES.join(", ")}`,
      `Priorities: ${PRIORITIES.join(", ")}`,
      `Labels: ${data.labels.join(", ") || "none"}`,
      `${q.allProjects ? "Projects" : "Open projects"}:${projects.length ? "" : " none"}`,
      ...projects.map((p) => `- ${projectLine(p)}`),
      `Your open requests:${data.requests.length ? "" : " none"}`,
      ...data.requests.map((r) => `- #${r.id} ${r.ticket}: ${r.question}`),
    ].join("\n");
    return { data, text };
  },
});

// ---------- tickets: read ----------

/** What an agent reads from a list: one short row per ticket, in the order of the text lines. */
const Rows = z.object({ items: z.array(ListRow), nextCursor: z.string().optional() });

const listTicketsTool = tool({
  name: "list_tickets",
  description:
    "Tickets matching filters, last updated first, one line each; pass nextCursor back for more.",
  input: z.strictObject({
    space: names.optional(),
    project: text.optional(),
    milestone: Id.optional(),
    state: z
      .array(z.enum([...TICKET_STATES, "open"]))
      .optional()
      .describe("open = backlog to in_review"),
    priority: z.array(Priority).optional(),
    label: names.optional(),
    assignee: z.union([Id, z.literal("none")]).optional(),
    parent: text.optional().describe("id, or none: top level"),
    text: text.optional(),
    archived: z.boolean().optional(),
    sort: TicketSort.optional(),
    limit: z.number().int().min(1).max(100).optional(),
    cursor: text.optional(),
  }),
  output: Rows,
  write: false,
  run({ db, actor }, { state, archived, limit, ...filters }) {
    const page = listTickets(db, actor, {
      ...filters,
      state: state && expandStates(state),
      includeArchived: archived,
      limit: limit ?? 25,
    });
    const data: z.infer<typeof Rows> = { items: page.items.map(listRow) };
    if (page.nextCursor) data.nextCursor = page.nextCursor;
    return { data, text: ticketLines(data.items, data.nextCursor) };
  },
});

const search = tool({
  name: "search",
  description: "Full-text search in tickets and comments; an exact id like NV-12 comes first.",
  input: z.strictObject({
    q: text,
    space: names.optional(),
    limit: z.number().int().min(1).max(50).optional(),
  }),
  output: SearchResult,
  write: false,
  run({ db, actor }, q) {
    const items = searchTickets(db, actor, { ...q, limit: q.limit ?? 10 });
    return { data: { items }, text: hitLines(items) };
  },
});

const getTicketTool = tool({
  name: "get_ticket",
  description:
    "One ticket in full with its last 3 comments; options for all or no comments, activity, cut long texts.",
  input: z.strictObject({
    key: text,
    comments: Comments.optional(),
    activity: z.boolean().optional(),
    truncate: z.number().int().min(50).max(100_000).optional(),
  }),
  output: TicketView,
  write: false,
  run({ db, actor }, q) {
    const key = ticketKey(q.key);
    const t = getTicket(db, actor, key);
    const short = (text: string) => cut(text, q.truncate);
    const view: z.infer<typeof TicketView> = {
      ...t,
      description: short(t.description),
      agentNotes: short(t.agentNotes),
      comments: lastComments(t.comments, q.comments).map((c) => ({ ...c, body: short(c.body) })),
      commentCount: t.comments.length,
    };
    if (q.activity) view.activity = listActivity(db, actor, { ticket: key, limit: 50 }).items;
    return { data: view, text: ticketText(view) };
  },
});

// ---------- tickets: write ----------

const createTicketsTool = tool({
  name: "create_tickets",
  description:
    "Create 1-50 tickets, all or nothing; a ref lets tickets of the batch be each other's parent or link target.",
  input: z.strictObject({
    tickets: z.array(
      z.strictObject({
        ref: text.optional(),
        space: text,
        title: text,
        description: text.optional(),
        agentNotes: text.optional(),
        state: TicketState.optional(),
        priority: Priority.optional(),
        project: text.optional(),
        milestone: Id.optional(),
        parent: text.optional(),
        labels: names.optional(),
        links: z.array(z.strictObject({ kind: NewLinkKind, target: text })).optional(),
      }),
    ),
  }),
  output: CreatedTickets,
  write: true,
  run({ db, actor }, q) {
    const created = createTickets(db, actor, q);
    const refOf = new Map(Object.entries(created.refs).map(([ref, key]) => [key, ref]));
    const list = created.keys.map((k) => (refOf.has(k) ? `${k} (${refOf.get(k)})` : k));
    return { data: created, text: `Created ${list.join(", ")}.` };
  },
});

const Updated = TicketDetail.pick({
  key: true,
  title: true,
  state: true,
  priority: true,
  labels: true,
  links: true,
}).extend({
  project: z.string().nullable(),
  /** Id of the comment added by this call. */
  comment: z.number().nullable(),
});

const updateTicketTool = tool({
  name: "update_ticket",
  description:
    "Change a ticket or comment on it, all or nothing: given fields only (null clears), add/remove lists, comment.",
  input: z.strictObject({
    key: text,
    title: text.optional(),
    description: text.optional(),
    agentNotes: text.optional(),
    state: TicketState.optional(),
    priority: Priority.optional(),
    project: text.nullable().optional(),
    milestone: Id.nullable().optional(),
    assignee: Id.nullable().optional(),
    parent: text.nullable().optional(),
    gitBranch: text.nullable().optional(),
    dueDate: text.nullable().optional(),
    archived: z.boolean().optional(),
    addLabels: names.optional(),
    removeLabels: names.optional(),
    addLinks: z
      .array(z.strictObject({ kind: NewLinkKind, target: text }))
      .max(MAX_STEPS)
      .optional(),
    removeLinks: z.array(Id).max(MAX_STEPS).optional(),
    comment: text.optional(),
  }),
  output: Updated,
  write: true,
  run({ db, actor }, { key: id, addLinks = [], removeLinks = [], comment: body, ...patch }) {
    const key = ticketKey(id);
    const changes = Object.keys(patch).length > 0;
    if (!changes && !addLinks.length && !removeLinks.length && body === undefined)
      throw invalid("nothing to change: give at least one field, a link or a comment");
    const { t, comment } = db.tx(() => {
      if (changes) updateTicket(db, actor, key, patch);
      for (const link of removeLinks) removeLink(db, actor, key, link);
      for (const [i, link] of addLinks.entries())
        under(`addLinks.${i}`, () => addLink(db, actor, key, link));
      const comment =
        body === undefined
          ? null
          : under("comment", () => addComment(db, actor, { ticket: key, body }).id);
      return { t: getTicket(db, actor, key), comment };
    });
    const data = Updated.parse({ ...t, project: t.project?.key ?? null, comment });
    const text = [
      `Updated ${ticketLine(data)}`,
      ...(t.labels.length ? [`labels ${t.labels.join(", ")}`] : []),
      ...t.links.map((l) => `- link #${l.id} ${l.kind} ${l.ticket.key} ${l.ticket.state}`),
      ...(comment === null ? [] : [`Comment #${comment} added.`]),
    ].join("\n");
    return { data, text };
  },
});

// ---------- projects ----------

const getProjectTool = tool({
  name: "get_project",
  description: "One project: summary, content, milestones with ids and progress, last 3 comments.",
  input: z.strictObject({ key: text, comments: Comments.optional() }),
  output: ProjectView,
  write: false,
  run({ db, actor }, q) {
    const p = getProject(db, actor, projectKey(q.key));
    const view = {
      ...p,
      comments: lastComments(p.comments, q.comments),
      commentCount: p.comments.length,
    };
    return { data: view, text: projectText(view) };
  },
});

const Saved = ProjectSummary.extend({
  milestones: z.array(Milestone),
  /** Id of the comment added by this call. */
  comment: z.number().nullable(),
});

const saveProject = tool({
  name: "save_project",
  description:
    "Create (space, name) or change (key) a project, all or nothing; milestones added, changed by id, or deleted; comment.",
  input: z.strictObject({
    key: text.optional(),
    space: text.optional(),
    name: text.optional(),
    summary: text.optional(),
    content: text.optional(),
    state: ProjectState.optional(),
    priority: Priority.optional(),
    targetDate: text.nullable().optional(),
    archived: z.boolean().optional(),
    milestones: z
      .array(
        z.strictObject({
          id: Id.optional(),
          delete: z.boolean().optional(),
          name: text.optional(),
          description: text.optional(),
          order: z.number().int().optional(),
          targetDate: text.nullable().optional(),
        }),
      )
      .max(MAX_STEPS)
      .optional(),
    comment: text.optional(),
  }),
  output: Saved,
  write: true,
  run({ db, actor }, { key: id, space, milestones = [], comment: body, ...fields }) {
    const changes = Object.keys(fields).length > 0;
    const { p, comment } = db.tx(() => {
      let key: string;
      if (id !== undefined) {
        key = projectKey(id);
        if (space !== undefined)
          throw invalid("space: the main space of a project does not change; leave it out");
        if (!changes && !milestones.length && body === undefined)
          throw invalid("nothing to change: give at least one field, a milestone or a comment");
        if (changes) updateProject(db, actor, key, fields);
      } else {
        const { name, targetDate } = fields;
        if (space === undefined || name === undefined)
          throw invalid(
            "space, name: both are needed to create a project; to change one, give its key",
          );
        key = createProject(db, actor, {
          ...fields,
          space,
          name,
          targetDate: targetDate ?? undefined,
        }).key;
      }
      for (const [i, m] of milestones.entries())
        under(`milestones.${i}`, () => {
          const { id: mid, delete: drop, ...rest } = m;
          if (drop) {
            if (mid === undefined) throw invalid("id: deleting needs the milestone id");
            deleteMilestone(db, actor, mid);
          } else if (mid !== undefined) updateMilestone(db, actor, mid, rest);
          else if (rest.name === undefined) throw invalid("name: a new milestone needs a name");
          else
            createMilestone(db, actor, key, {
              ...rest,
              name: rest.name,
              targetDate: rest.targetDate ?? undefined,
            });
        });
      const comment =
        body === undefined
          ? null
          : under("comment", () => addComment(db, actor, { project: key, body }).id);
      return { p: getProject(db, actor, key), comment };
    });
    const data: z.infer<typeof Saved> = {
      ...ProjectSummary.parse(p),
      milestones: p.milestones,
      comment,
    };
    const text = [
      `Saved ${projectLine(p)}`,
      ...p.milestones.map((m) => `- ${milestoneLine(m)}`),
      ...(comment === null ? [] : [`Comment #${comment} added.`]),
    ].join("\n");
    return { data, text };
  },
});

// ---------- requests to the owner ----------

const askOwnerTool = tool({
  name: "ask_owner",
  description:
    "Ask the owner a decision on a ticket, 2-10 choices or a free answer; read it later in list_requests.",
  input: z.strictObject({ ticket: text, question: text, choices: names.optional() }),
  output: OwnerRequest,
  write: true,
  run({ db, actor }, q) {
    const r = askOwner(db, actor, q);
    return { data: r, text: `Request #${r.id} open on ${r.ticket}.` };
  },
});

const listRequestsTool = tool({
  name: "list_requests",
  description:
    "Requests to the owner, newest first: open by default, answered ones with the answer; mine = yours only.",
  input: z.strictObject({
    state: RequestState.optional(),
    ticket: text.optional(),
    mine: z.boolean().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
  output: RequestList,
  write: false,
  run({ db, actor }, { mine, limit, ...q }) {
    const items = listRequests(db, actor, {
      ...q,
      askedBy: mine ? actor.id : undefined,
      limit: limit ?? 20,
    });
    return { data: { items }, text: items.map(requestLine).join("\n") || "No requests." };
  },
});

const withdrawTool = tool({
  name: "withdraw_request",
  description: "Withdraw your open request when it no longer needs an answer.",
  input: z.strictObject({ id: Id }),
  output: OwnerRequest,
  write: true,
  run({ db, actor }, q) {
    const r = withdrawRequest(db, actor, q.id);
    return { data: r, text: `Request #${r.id} withdrawn.` };
  },
});

export const TOOLS: Tool[] = [
  orient,
  listTicketsTool,
  search,
  getTicketTool,
  createTicketsTool,
  updateTicketTool,
  getProjectTool,
  saveProject,
  askOwnerTool,
  listRequestsTool,
  withdrawTool,
];
