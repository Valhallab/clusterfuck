import { z } from "zod";

/** Size limits on every stored text (characters). */
export const LIMITS = {
  title: 300,
  markdown: 100_000,
  comment: 50_000,
  actorLabel: 60,
  actorName: 80,
  spaceName: 80,
  labelName: 40,
  labelDescription: 300,
  projectName: 120,
  projectSummary: 300,
  milestoneName: 120,
  milestoneDescription: 2_000,
  question: 5_000,
  choice: 200,
  choices: 10,
  answer: 5_000,
  attachmentTitle: 300,
  url: 2_000,
  gitBranch: 200,
  search: 200,
  bulkTickets: 50,
  pageSize: 200,
} as const;

export const TICKET_STATES = [
  "backlog",
  "todo",
  "in_progress",
  "in_review",
  "done",
  "canceled",
  "duplicate",
] as const;
export const TicketState = z.enum(TICKET_STATES);
export type TicketState = z.infer<typeof TicketState>;

/** States counted as "open" (not finished, not dropped). */
export const OPEN_STATES = ["backlog", "todo", "in_progress", "in_review"] as const;
/** States excluded from project progress. */
export const DROPPED_STATES = ["canceled", "duplicate"] as const;

export const PRIORITIES = ["none", "low", "medium", "high", "urgent"] as const;
export const Priority = z.enum(PRIORITIES);
export type Priority = z.infer<typeof Priority>;

export const ActorKind = z.enum(["human", "agent", "system"]);
export type ActorKind = z.infer<typeof ActorKind>;

/** A single line of text: trimmed, not empty, no control characters. */
export const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1, "must not be empty")
    .max(max, `must be at most ${max} characters`)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
    .regex(/^[^\u0000-\u001f\u007f]*$/, "must be a single line without control characters");

/** Markdown text (may be empty). */
export const markdown = (max: number) =>
  z
    .string()
    .max(max, `must be at most ${max} characters`)
    .refine((s) => !s.includes("\u0000"), "must not contain NUL characters");

export const SpaceKey = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9]{1,9}$/, "space key: a letter then 1-9 letters or digits, e.g. NV")
  .transform((s) => s.toUpperCase());

export const TicketKey = z
  .string()
  .trim()
  .regex(/^[A-Za-z][A-Za-z0-9]{1,9}-[1-9][0-9]{0,8}$/, "ticket identifier like NV-41")
  .transform((s) => s.toUpperCase());

export const ProjectKey = z
  .string()
  .trim()
  .regex(/^[Pp]-[A-Za-z][A-Za-z0-9]{1,9}-[1-9][0-9]{0,8}$/, "project identifier like P-NV-3")
  .transform((s) => s.toUpperCase());

/** Calendar day, 'YYYY-MM-DD'. */
export const Day = z.iso.date();
/** Instant, ISO 8601 UTC. */
export const Instant = z.iso.datetime();

export const Id = z.number().int().positive();

export const ActorRef = z.object({ id: Id, kind: ActorKind, name: z.string() });
export type ActorRef = z.infer<typeof ActorRef>;

export const TicketRef = z.object({ key: z.string(), title: z.string(), state: TicketState });
export type TicketRef = z.infer<typeof TicketRef>;

/** Opaque pagination cursor. */
export const Cursor = z.string().max(500);

export const ERROR_CODES = ["not_found", "forbidden", "invalid", "conflict"] as const;
export const ErrorCode = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof ErrorCode>;

/** Error body of the API: `{ error: { code, message } }`. */
export const ErrorBody = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type ErrorBody = z.infer<typeof ErrorBody>;
