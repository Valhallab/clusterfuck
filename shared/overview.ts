import { z } from "zod";
import { Activity } from "./activity.ts";
import { SpaceKey, TicketState } from "./common.ts";
import { ProjectSummary } from "./projects.ts";
import { OwnerRequest } from "./requests.ts";

export const OverviewQuery = z.strictObject({
  space: z.array(SpaceKey).max(20).optional(),
  days: z.number().int().min(1).max(366).default(30),
  /** IANA time zone used to cut days, e.g. Europe/Paris. */
  timeZone: z
    .string()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "unknown IANA time zone, e.g. Europe/Paris")
    .default("UTC"),
});
export type OverviewQuery = z.input<typeof OverviewQuery>;

export const Overview = z.object({
  counts: z.array(z.object({ space: z.string(), state: TicketState, count: z.number() })),
  /** One entry per day of the period, oldest first. `done` counts tickets finished that day. */
  perDay: z.array(z.object({ day: z.string(), created: z.number(), done: z.number() })),
  projects: z.array(ProjectSummary),
  openRequests: z.object({ count: z.number(), latest: z.array(OwnerRequest) }),
  /** Latest writes made by agents. */
  agentActivity: z.array(Activity),
});
export type Overview = z.infer<typeof Overview>;
