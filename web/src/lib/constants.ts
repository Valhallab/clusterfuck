/**
 * Values of the shared schemas the screens need at run time. Written again here because importing
 * them from `shared/` would load the schema library with the first display; `constants.test.ts`
 * fails when they differ.
 */
import type { Priority, TicketState } from "#shared/common.ts";
import type { ProjectState } from "#shared/projects.ts";
import type { NewLinkKind, TicketListQuery } from "#shared/tickets.ts";

export type TicketSort = NonNullable<TicketListQuery["sort"]>;

/** Ticket states in the order of the lists: what moves first, what is over last. */
export const LIST_STATES = [
  "in_progress",
  "in_review",
  "todo",
  "backlog",
  "done",
  "canceled",
  "duplicate",
] as const satisfies readonly TicketState[];
export const OPEN_STATES = [
  "in_progress",
  "in_review",
  "todo",
  "backlog",
] as const satisfies readonly TicketState[];
/** Ticket states in the order of the work, for the choice of a state. */
export const STATES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "canceled",
  "duplicate",
] as const satisfies readonly TicketState[];
/** Priorities, highest first. */
export const PRIORITIES = [
  "urgent",
  "high",
  "medium",
  "low",
  "none",
] as const satisfies readonly Priority[];
export const SORTS = [
  "updated",
  "created",
  "priority",
  "number",
] as const satisfies readonly TicketSort[];
export const PROJECT_STATES = [
  "in_progress",
  "planned",
  "completed",
  "canceled",
] as const satisfies readonly ProjectState[];
export const LINK_KINDS = [
  "related",
  "blocks",
  "blocked_by",
  "duplicate_of",
] as const satisfies readonly NewLinkKind[];

/** Longest texts the server takes (characters), for the `maxLength` of the fields. */
export const MAX = {
  title: 300,
  markdown: 100_000,
  comment: 50_000,
  answer: 5_000,
  search: 200,
  spaceName: 80,
  labelName: 40,
  labelDescription: 300,
  projectName: 120,
  projectSummary: 300,
  milestoneName: 120,
  milestoneDescription: 2_000,
  actorName: 80,
  attachmentTitle: 300,
  url: 2_000,
  email: 254,
  password: 256,
  factorName: 60,
} as const;
export const PASSWORD_MIN = 12;

/** Forms of the identifiers: a space ("NV"), a ticket ("NV-12"), a project ("P-NV-3"). */
const SPACE = "[A-Z][A-Z0-9]{1,9}";
const NUMBER = "[1-9]\\d{0,8}";
export const SPACE_KEY = new RegExp(`^${SPACE}$`);
export const TICKET_KEY = new RegExp(`^${SPACE}-${NUMBER}$`);
export const PROJECT_KEY = new RegExp(`^P-${SPACE}-${NUMBER}$`);
/** Every ticket or project identifier in a text. */
export const KEYS_IN_TEXT = new RegExp(`\\b(?:P-)?${SPACE}-${NUMBER}\\b`, "g");
