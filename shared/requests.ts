import { z } from "zod";
import { ActorRef, Id, LIMITS, line, markdown, SpaceKey, TicketKey } from "./common.ts";

export const RequestState = z.enum(["open", "answered", "withdrawn"]);
export type RequestState = z.infer<typeof RequestState>;

/** A question an agent asks the owner on a ticket ("For you" on screen). */
export const OwnerRequest = z.object({
  id: Id,
  ticket: z.string(),
  ticketTitle: z.string(),
  question: z.string(),
  choices: z.array(z.string()).nullable(),
  state: RequestState,
  askedBy: ActorRef,
  askedLabel: z.string().nullable(),
  askedAt: z.string(),
  /** Set once answered: the chosen choice and/or a free text. */
  answer: z.object({ choice: z.string().nullable(), text: z.string().nullable() }).nullable(),
  closedBy: ActorRef.nullable(),
  closedAt: z.string().nullable(),
});
export type OwnerRequest = z.infer<typeof OwnerRequest>;

export const AskOwnerInput = z.strictObject({
  ticket: TicketKey,
  question: markdown(LIMITS.question).refine((s) => s.trim().length > 0, "must not be empty"),
  choices: z
    .array(line(LIMITS.choice))
    .min(2, "give at least 2 choices, or none for a free answer")
    .max(LIMITS.choices)
    .refine((c) => new Set(c).size === c.length, "choices must be distinct")
    .optional(),
});
export type AskOwnerInput = z.input<typeof AskOwnerInput>;

export const AnswerInput = z
  .strictObject({
    choice: line(LIMITS.choice).optional(),
    text: markdown(LIMITS.answer).optional(),
  })
  .refine((a) => a.choice !== undefined || (a.text ?? "").trim() !== "", "give a choice or a text");
export type AnswerInput = z.input<typeof AnswerInput>;

export const RequestListQuery = z.strictObject({
  state: RequestState.default("open"),
  space: z.array(SpaceKey).max(20).optional(),
  ticket: TicketKey.optional(),
  /** Actor id: only the requests this actor asked. */
  askedBy: Id.optional(),
  limit: z.number().int().min(1).max(LIMITS.pageSize).default(50),
});
export type RequestListQuery = z.input<typeof RequestListQuery>;
