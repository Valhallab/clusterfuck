// REST API conventions shared by the server and the interface: base path, query-string
// schemas (strings in, the business query out), list envelopes.
import { z } from "zod";
import { ActivityQuery } from "./activity.ts";
import { ActorRef, OPEN_STATES } from "./common.ts";
import { OverviewQuery } from "./overview.ts";
import { ProjectListQuery, ProjectSummary } from "./projects.ts";
import { OwnerRequest, RequestListQuery } from "./requests.ts";
import { SearchHit, SearchQuery } from "./search.ts";
import { TicketListQuery } from "./tickets.ts";

export const API_BASE = "/api/v1";

/** List answers that are not paginated: `{ items: [...] }`. */
export const Items = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item) });

export const SearchResult = Items(SearchHit);
export type SearchResult = z.infer<typeof SearchResult>;
export const ProjectList = Items(ProjectSummary);
export type ProjectList = z.infer<typeof ProjectList>;
export const RequestList = Items(OwnerRequest);
export type RequestList = z.infer<typeof RequestList>;
/** Actors as the API shows them: id, kind and name, nothing else. */
export const ActorList = Items(ActorRef);
export type ActorList = z.infer<typeof ActorList>;

// ---------- query strings ----------
// A list is the same key repeated (`space=NV&space=LAB`); booleans are `true` / `false`.

const list = z
  .union([z.string(), z.array(z.string())])
  .transform((v) => (typeof v === "string" ? [v] : v));
/** A whole number written in a query string or a path. */
export const int = z
  .string()
  .regex(/^\d{1,15}$/, "must be a whole number")
  .transform(Number);
const bool = z
  .enum(["true", "false"], { error: "must be true or false" })
  .transform((v) => v === "true");
const text = z.string();

/**
 * Replaces `open` by every open state, alone or mixed with other states. Typed as the query's
 * state filter, which checks each value.
 */
export const expandStates = (states: readonly string[]) =>
  [...new Set(states.flatMap((s) => (s === "open" ? OPEN_STATES : [s])))] as z.input<
    typeof TicketListQuery
  >["state"];

export const TicketListParams = z
  .strictObject({
    space: list.optional(),
    project: text.optional(),
    milestone: int.optional(),
    /** One or more states; `open` stands for every open state. */
    state: list.transform(expandStates).optional(),
    priority: list.optional(),
    label: list.optional(),
    /** Actor id, or `none`. */
    assignee: z.union([z.literal("none"), int]).optional(),
    /** Ticket id, or `none`. */
    parent: text.optional(),
    text: text.optional(),
    updatedSince: text.optional(),
    includeArchived: bool.optional(),
    sort: text.optional(),
    order: text.optional(),
    limit: int.optional(),
    cursor: text.optional(),
  })
  .pipe(TicketListQuery);

export const SearchParams = z
  .strictObject({
    q: text,
    space: list.optional(),
    includeArchived: bool.optional(),
    limit: int.optional(),
  })
  .pipe(SearchQuery);

export const ProjectListParams = z
  .strictObject({
    space: list.optional(),
    state: list.optional(),
    includeArchived: bool.optional(),
  })
  .pipe(ProjectListQuery);

export const RequestListParams = z
  .strictObject({
    state: text.optional(),
    space: list.optional(),
    ticket: text.optional(),
    askedBy: int.optional(),
    limit: int.optional(),
  })
  .pipe(RequestListQuery);

export const ActivityParams = z
  .strictObject({
    ticket: text.optional(),
    project: text.optional(),
    actorKind: text.optional(),
    limit: int.optional(),
    cursor: text.optional(),
  })
  .pipe(ActivityQuery);

export const OverviewParams = z
  .strictObject({
    space: list.optional(),
    days: int.optional(),
    timeZone: text.optional(),
  })
  .pipe(OverviewQuery);

/** Builds a query string from a query object: lists repeat their key, null and undefined are left out. */
export function toSearchParams(query: Record<string, unknown>): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query))
    for (const v of Array.isArray(value) ? value : [value])
      if (v !== undefined && v !== null) params.append(key, String(v));
  return params;
}

/** Reads URL search params into the plain object the *Params schemas parse. */
export function fromSearchParams(params: URLSearchParams): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    out[key] = values.length === 1 ? (values[0] as string) : values;
  }
  return out;
}
