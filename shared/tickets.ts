import { z } from "zod";
import { Comment } from "./comments.ts";
import {
  ActorRef,
  Cursor,
  Day,
  Id,
  Instant,
  LIMITS,
  line,
  markdown,
  Priority,
  ProjectKey,
  SpaceKey,
  TicketKey,
  TicketRef,
  TicketState,
} from "./common.ts";
import { OwnerRequest } from "./requests.ts";

/** Link kinds as seen from one ticket. Stored as blocks / duplicate / related. */
export const LinkKind = z.enum([
  "blocks",
  "blocked_by",
  "duplicate_of",
  "duplicated_by",
  "related",
]);
export type LinkKind = z.infer<typeof LinkKind>;
/** Link kinds accepted when creating a link from a ticket. */
export const NewLinkKind = z.enum(["blocks", "blocked_by", "duplicate_of", "related"]);
export type NewLinkKind = z.infer<typeof NewLinkKind>;

const httpsUrl = z
  .url({ protocol: /^https$/, error: "must be an https:// address" })
  .max(LIMITS.url, `must be at most ${LIMITS.url} characters`);

const labelNames = z.array(line(LIMITS.labelName)).max(20);

// ---------- list ----------

export const TicketSort = z.enum(["updated", "created", "priority", "number"]);
export const TicketListQuery = z.strictObject({
  space: z.array(SpaceKey).max(20).optional(),
  project: ProjectKey.optional(),
  /** Milestone id; requires nothing else. */
  milestone: Id.optional(),
  /** States, or "open" for backlog + todo + in_progress + in_review. */
  state: z.union([z.literal("open"), z.array(TicketState).min(1)]).optional(),
  priority: z.array(Priority).min(1).optional(),
  label: z.array(line(LIMITS.labelName)).max(10).optional(),
  /** Actor id, or "none" for unassigned tickets. */
  assignee: z.union([Id, z.literal("none")]).optional(),
  /** Parent ticket, or "none" for top-level tickets only. */
  parent: z.union([TicketKey, z.literal("none")]).optional(),
  /** Full-text filter (same engine as search). */
  text: line(LIMITS.search).optional(),
  updatedSince: Instant.optional(),
  includeArchived: z.boolean().default(false),
  sort: TicketSort.default("updated"),
  order: z.enum(["asc", "desc"]).default("desc"),
  limit: z.number().int().min(1).max(LIMITS.pageSize).default(50),
  cursor: Cursor.optional(),
});
export type TicketListQuery = z.input<typeof TicketListQuery>;

/** Compact row of a ticket list. */
export const TicketRow = z.object({
  key: z.string(),
  title: z.string(),
  state: TicketState,
  priority: Priority,
  project: z.string().nullable(),
  milestone: z.string().nullable(),
  parent: z.string().nullable(),
  assignee: ActorRef.nullable(),
  labels: z.array(z.string()),
  updatedAt: z.string(),
});
export type TicketRow = z.infer<typeof TicketRow>;

export const TicketPage = z.object({
  items: z.array(TicketRow),
  /** Pass back as `cursor` for the next page; null on the last page. */
  nextCursor: z.string().nullable(),
});
export type TicketPage = z.infer<typeof TicketPage>;

// ---------- detail ----------

export const TicketLink = z.object({ id: Id, kind: LinkKind, ticket: TicketRef });
export type TicketLink = z.infer<typeof TicketLink>;

export const Attachment = z.object({
  id: Id,
  title: z.string(),
  subtitle: z.string(),
  url: z.string(),
  createdAt: z.string(),
});
export type Attachment = z.infer<typeof Attachment>;

export const TicketDetail = z.object({
  key: z.string(),
  space: z.string(),
  number: z.number(),
  title: z.string(),
  description: z.string(),
  agentNotes: z.string(),
  state: TicketState,
  priority: Priority,
  project: z.object({ key: z.string(), name: z.string() }).nullable(),
  milestone: z.object({ id: Id, name: z.string() }).nullable(),
  parent: TicketRef.nullable(),
  children: z.array(TicketRef),
  assignee: ActorRef.nullable(),
  gitBranch: z.string().nullable(),
  dueDate: z.string().nullable(),
  labels: z.array(z.string()),
  links: z.array(TicketLink),
  attachments: z.array(Attachment),
  comments: z.array(Comment),
  requests: z.array(OwnerRequest),
  createdBy: ActorRef,
  createdAt: z.string(),
  updatedAt: z.string(),
  startedAt: z.string().nullable(),
  completedAt: z.string().nullable(),
  canceledAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});
export type TicketDetail = z.infer<typeof TicketDetail>;

// ---------- writes ----------

const ticketFields = {
  title: line(LIMITS.title),
  description: markdown(LIMITS.markdown),
  agentNotes: markdown(LIMITS.markdown),
  state: TicketState,
  priority: Priority,
  /** Project identifier, or null to detach. */
  project: ProjectKey.nullable(),
  /** Milestone id (must belong to the ticket's project), or null. */
  milestone: Id.nullable(),
  assignee: Id.nullable(),
  gitBranch: line(LIMITS.gitBranch).nullable(),
  dueDate: Day.nullable(),
};

export const CreateTicketInput = z.strictObject({
  space: SpaceKey,
  title: ticketFields.title,
  description: ticketFields.description.default(""),
  agentNotes: ticketFields.agentNotes.default(""),
  state: ticketFields.state.default("backlog"),
  priority: ticketFields.priority.default("none"),
  project: ProjectKey.optional(),
  milestone: Id.optional(),
  parent: TicketKey.optional(),
  assignee: Id.optional(),
  gitBranch: line(LIMITS.gitBranch).optional(),
  dueDate: Day.optional(),
  labels: labelNames.default([]),
});
export type CreateTicketInput = z.input<typeof CreateTicketInput>;

/** One ticket of a bulk creation. `ref` names it so the others can point at it. */
const BulkTicket = CreateTicketInput.omit({ parent: true }).extend({
  ref: z
    .string()
    .regex(/^[a-z0-9_-]{1,40}$/, "ref: 1-40 lowercase letters, digits, - or _")
    .optional(),
  /** Parent: a ref of this batch or an existing ticket identifier. */
  parent: z.string().max(40).optional(),
  links: z
    .array(
      z.strictObject({
        kind: NewLinkKind,
        /** A ref of this batch or an existing ticket identifier. */
        target: z.string().max(40),
      }),
    )
    .max(50)
    .default([]),
});

export const CreateTicketsInput = z.strictObject({
  tickets: z.array(BulkTicket).min(1).max(LIMITS.bulkTickets),
});
export type CreateTicketsInput = z.input<typeof CreateTicketsInput>;

export const CreatedTickets = z.object({
  /** Identifiers in input order. */
  keys: z.array(z.string()),
  /** ref -> identifier, for tickets that had a ref. */
  refs: z.record(z.string(), z.string()),
});
export type CreatedTickets = z.infer<typeof CreatedTickets>;

/** Only the fields present change. */
export const UpdateTicketInput = z
  .strictObject({
    ...ticketFields,
    parent: TicketKey.nullable(),
    archived: z.boolean(),
    addLabels: labelNames,
    removeLabels: labelNames,
  })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "nothing to change: give at least one field");
export type UpdateTicketInput = z.input<typeof UpdateTicketInput>;

export const LinkInput = z.strictObject({
  kind: NewLinkKind,
  target: TicketKey,
});
export type LinkInput = z.input<typeof LinkInput>;

export const AttachmentInput = z.strictObject({
  title: line(LIMITS.attachmentTitle),
  subtitle: z.string().trim().max(LIMITS.attachmentTitle).default(""),
  url: httpsUrl,
});
export type AttachmentInput = z.input<typeof AttachmentInput>;
