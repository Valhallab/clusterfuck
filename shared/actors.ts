import { z } from "zod";
import { ActorKind, Id, LIMITS, line } from "./common.ts";

export const ActorInfo = z.object({
  id: Id,
  kind: ActorKind,
  name: z.string(),
  disabledAt: z.string().nullable(),
});
export type ActorInfo = z.infer<typeof ActorInfo>;

export const CreateActorInput = z.strictObject({
  kind: ActorKind,
  name: line(LIMITS.actorName),
});
export type CreateActorInput = z.input<typeof CreateActorInput>;

/** Free label a session gives itself ("Nightly triage"), stored with each of its writes. */
export const ActorLabel = line(LIMITS.actorLabel);
