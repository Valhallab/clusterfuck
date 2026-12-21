import { z } from "zod";
import { LIMITS, SpaceKey, TicketState } from "./common.ts";

export const SearchQuery = z.strictObject({
  q: z.string().trim().min(1, "give something to search").max(LIMITS.search),
  space: z.array(SpaceKey).max(20).optional(),
  includeArchived: z.boolean().default(true),
  limit: z.number().int().min(1).max(100).default(20),
});
export type SearchQuery = z.input<typeof SearchQuery>;

export const SearchHit = z.object({
  key: z.string(),
  title: z.string(),
  state: TicketState,
  /** Short excerpt with matches wrapped in [ and ]; empty for an exact identifier hit. */
  snippet: z.string(),
});
export type SearchHit = z.infer<typeof SearchHit>;
