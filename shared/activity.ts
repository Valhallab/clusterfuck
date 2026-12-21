import { z } from "zod";
import { ActorKind, ActorRef, Cursor, Id, LIMITS, ProjectKey, TicketKey } from "./common.ts";

export const ACTIVITY_KINDS = [
  "created",
  "state",
  "priority",
  "project",
  "milestone",
  "assignee",
  "title",
  "description",
  "agent_notes",
  "parent",
  "due_date",
  "git_branch",
  "archived",
  "label_added",
  "label_removed",
  "link_added",
  "link_removed",
  "attachment_added",
  "attachment_removed",
  "comment",
  "request_opened",
  "request_answered",
  "request_withdrawn",
  "project_created",
  "project_updated",
] as const;
export const ActivityKind = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof ActivityKind>;

export const Activity = z.object({
  id: Id,
  ticket: z.string().nullable(),
  project: z.string().nullable(),
  actor: ActorRef,
  actorLabel: z.string().nullable(),
  at: z.string(),
  kind: ActivityKind,
  old: z.string().nullable(),
  new: z.string().nullable(),
});
export type Activity = z.infer<typeof Activity>;

export const ActivityQuery = z.strictObject({
  ticket: TicketKey.optional(),
  project: ProjectKey.optional(),
  actorKind: ActorKind.optional(),
  limit: z.number().int().min(1).max(LIMITS.pageSize).default(50),
  /** Newest first; pass back nextCursor for older rows. */
  cursor: Cursor.optional(),
});
export type ActivityQuery = z.input<typeof ActivityQuery>;

export const ActivityPage = z.object({
  items: z.array(Activity),
  nextCursor: z.string().nullable(),
});
export type ActivityPage = z.infer<typeof ActivityPage>;
