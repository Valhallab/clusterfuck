import { z } from "zod";
import { ActorRef, Id, LIMITS, markdown, ProjectKey, TicketKey } from "./common.ts";

export const Comment = z.object({
  id: Id,
  body: z.string(),
  author: ActorRef,
  authorLabel: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Comment = z.infer<typeof Comment>;

const body = markdown(LIMITS.comment).refine((s) => s.trim().length > 0, "must not be empty");

/**
 * A comment goes on a ticket or on a project, never both. One object rather than a union: a union
 * refuses with a bare "Invalid input", this names the wrong field.
 */
export const AddCommentInput = z
  .strictObject({ ticket: TicketKey.optional(), project: ProjectKey.optional(), body })
  .refine(
    (c) => (c.ticket === undefined) !== (c.project === undefined),
    "ticket, project: give one of the two",
  );
export type AddCommentInput = { body: string } & ({ ticket: string } | { project: string });

export const EditCommentInput = z.strictObject({ body });
export type EditCommentInput = z.input<typeof EditCommentInput>;
