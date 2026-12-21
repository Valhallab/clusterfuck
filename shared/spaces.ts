import { z } from "zod";
import { LIMITS, line, SpaceKey } from "./common.ts";

export const SpaceInput = z.strictObject({ key: SpaceKey, name: line(LIMITS.spaceName) });
export type SpaceInput = z.input<typeof SpaceInput>;

export const Space = z.object({
  key: z.string(),
  name: z.string(),
  lastNumber: z.number(),
  ticketCount: z.number(),
  openCount: z.number(),
});
export type Space = z.infer<typeof Space>;
