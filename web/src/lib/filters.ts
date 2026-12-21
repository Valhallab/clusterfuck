/**
 * The filters of the ticket list, kept in the address: a link can be shared and the browser's
 * back key works. The default view (open tickets, last updated first) has a bare address.
 */
import type { Priority, TicketState } from "#shared/common.ts";
import type { Overview } from "#shared/overview.ts";
import { PATHS } from "@/shell/nav.ts";
import {
  LIST_STATES,
  MAX,
  OPEN_STATES,
  PRIORITIES,
  PROJECT_KEY,
  SORTS,
  SPACE_KEY,
  type TicketSort,
} from "./constants.ts";

export type Filters = {
  space: string[];
  /** Never empty: the open states by default. */
  state: TicketState[];
  priority: Priority[];
  project: string | null;
  label: string[];
  text: string;
  sort: TicketSort;
};

export const DEFAULT_FILTERS: Filters = {
  space: [],
  state: [...OPEN_STATES],
  priority: [],
  project: null,
  label: [],
  text: "",
  sort: "updated",
};

const among = <T extends string>(all: readonly T[], values: readonly string[]) =>
  all.filter((value) => values.includes(value));

/** Reads an address; whatever it does not understand is ignored. */
export function readFilters(params: URLSearchParams): Filters {
  const states = params.getAll("state");
  const chosen = states.includes("all") ? [...LIST_STATES] : among(LIST_STATES, states);
  const project = params.get("project")?.toUpperCase() ?? "";
  const sort = params.get("sort");
  return {
    space: [
      ...new Set(
        params
          .getAll("space")
          .map((key) => key.toUpperCase())
          .filter((key) => SPACE_KEY.test(key)),
      ),
    ],
    state: chosen.length > 0 ? chosen : [...OPEN_STATES],
    priority: among(PRIORITIES, params.getAll("priority")),
    project: PROJECT_KEY.test(project) ? project : null,
    label: [...new Set(params.getAll("label").filter((name) => name.trim()))].slice(0, 10),
    text: (params.get("text") ?? "").slice(0, MAX.search),
    sort: SORTS.find((value) => value === sort) ?? DEFAULT_FILTERS.sort,
  };
}

const sameStates = (a: readonly TicketState[], b: readonly TicketState[]) =>
  a.length === b.length && a.every((state) => b.includes(state));

/** The address of a view: only what differs from the default. */
export function writeFilters(filters: Filters): URLSearchParams {
  const params = new URLSearchParams();
  for (const space of filters.space) params.append("space", space);
  if (sameStates(filters.state, LIST_STATES)) params.append("state", "all");
  else if (!sameStates(filters.state, OPEN_STATES))
    for (const state of filters.state) params.append("state", state);
  for (const priority of filters.priority) params.append("priority", priority);
  if (filters.project) params.append("project", filters.project);
  for (const label of filters.label) params.append("label", label);
  if (filters.text.trim()) params.append("text", filters.text);
  if (filters.sort !== DEFAULT_FILTERS.sort) params.append("sort", filters.sort);
  return params;
}

/** Path of the ticket list for a view. */
export function ticketsPath(filters: Partial<Filters>): string {
  const search = writeFilters({ ...DEFAULT_FILTERS, ...filters }).toString();
  return PATHS.tickets + (search && `?${search}`);
}

/** True when something narrows the list besides the spaces and the states. */
export const isNarrowed = (filters: Filters) =>
  filters.priority.length > 0 ||
  filters.project !== null ||
  filters.label.length > 0 ||
  filters.text.trim() !== "";
export const hasOpenStates = (filters: Filters) => sameStates(filters.state, OPEN_STATES);

/** Tickets in some states, in all spaces or some of them, from the counts of the overview. */
export const countTickets = (
  counts: Overview["counts"],
  states: readonly TicketState[] = OPEN_STATES,
  spaces: readonly string[] = [],
) =>
  counts
    .filter(
      (item) => states.includes(item.state) && (spaces.length === 0 || spaces.includes(item.space)),
    )
    .reduce((sum, item) => sum + item.count, 0);
