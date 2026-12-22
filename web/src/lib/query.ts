/** The cache of what the server gave: keys, reads, and what to read again after a change. */
import {
  infiniteQueryOptions,
  keepPreviousData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import type { ActivityPage } from "#shared/activity.ts";
import type { ActorRef, TicketState } from "#shared/common.ts";
import type { Label } from "#shared/labels.ts";
import type { Overview } from "#shared/overview.ts";
import type { ProjectDetail, ProjectSummary } from "#shared/projects.ts";
import type { OwnerRequest, RequestState } from "#shared/requests.ts";
import type { SearchHit } from "#shared/search.ts";
import type { Space } from "#shared/spaces.ts";
import type { TicketDetail, TicketPage } from "#shared/tickets.ts";
import { ApiError, api, apiPath } from "./api.ts";
import type { Filters } from "./filters.ts";

type List<Item> = { items: Item[] };
const MINUTE = 60_000;

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Agents write all the time: coming back to the tab reads again, a click in between does not.
      staleTime: 10_000,
      gcTime: 30 * MINUTE,
      // Try again when the server did not answer, never when it refused.
      retry: (count, error) =>
        count < 2 && error instanceof ApiError && (error.status === 0 || error.status >= 500),
    },
  },
});

const items = async <Item>(path: string, signal: AbortSignal) =>
  (await api.get<List<Item>>(path, signal)).items;

/**
 * Days read at once: the longest period of the overview and the one before it. Changing the
 * period then reads nothing.
 */
const OVERVIEW_DAYS = 180;

export const overviewQuery = queryOptions({
  queryKey: ["overview"],
  queryFn: ({ signal }) =>
    api.get<Overview>(
      apiPath("/overview", {
        days: OVERVIEW_DAYS,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
      signal,
    ),
});
export const spacesQuery = queryOptions({
  queryKey: ["spaces"],
  queryFn: ({ signal }) => items<Space>(apiPath("/spaces"), signal),
});
export const labelsQuery = queryOptions({
  queryKey: ["labels"],
  queryFn: ({ signal }) => items<Label>(apiPath("/labels"), signal),
  staleTime: 5 * MINUTE,
});
export const actorsQuery = queryOptions({
  queryKey: ["actors"],
  queryFn: ({ signal }) => items<ActorRef>(apiPath("/actors"), signal),
  staleTime: 5 * MINUTE,
});
export const projectsQuery = queryOptions({
  queryKey: ["projects"],
  queryFn: ({ signal }) => items<ProjectSummary>(apiPath("/projects"), signal),
});
export const projectQuery = (key: string) =>
  queryOptions({
    queryKey: ["project", key],
    queryFn: ({ signal }) =>
      api.get<ProjectDetail>(apiPath(`/projects/${encodeURIComponent(key)}`), signal),
  });
export const ticketQuery = (key: string) =>
  queryOptions({
    queryKey: ["ticket", key],
    queryFn: ({ signal }) =>
      api.get<TicketDetail>(apiPath(`/tickets/${encodeURIComponent(key)}`), signal),
  });
export const requestsQuery = (state: RequestState) =>
  queryOptions({
    queryKey: ["requests", state],
    queryFn: ({ signal }) =>
      items<OwnerRequest>(
        apiPath("/requests", { state, limit: state === "open" ? 200 : 50 }),
        signal,
      ),
  });
export const searchQuery = (q: string) =>
  queryOptions({
    queryKey: ["search", q],
    queryFn: ({ signal }) => items<SearchHit>(apiPath("/search", { q, limit: 20 }), signal),
    enabled: q !== "",
    placeholderData: keepPreviousData,
  });

const pages = {
  initialPageParam: null as string | null,
  getNextPageParam: (last: { nextCursor: string | null }) => last.nextCursor,
};

export const activityQuery = (ticket: string) =>
  infiniteQueryOptions({
    queryKey: ["activity", ticket],
    queryFn: ({ signal, pageParam }) =>
      api.get<ActivityPage>(
        apiPath("/activity", { ticket, limit: 100, cursor: pageParam }),
        signal,
      ),
    ...pages,
  });

/** One state of the ticket list, page by page. */
export const ticketsQuery = (filters: Omit<Filters, "state">, state: TicketState) =>
  infiniteQueryOptions({
    queryKey: ["tickets", state, filters],
    queryFn: ({ signal, pageParam }) =>
      api.get<TicketPage>(
        apiPath("/tickets", {
          ...filters,
          text: filters.text.trim(),
          state,
          // A short first page for the display, long ones after: reading again reads them all.
          limit: pageParam ? 200 : 50,
          cursor: pageParam,
        }),
        signal,
      ),
    ...pages,
    placeholderData: keepPreviousData,
  });
/** Every ticket of a project, page by page: the archived ones too, its progress counts them. */
export const projectTicketsQuery = (project: string) =>
  infiniteQueryOptions({
    queryKey: ["tickets", "project", project],
    queryFn: ({ signal, pageParam }) =>
      api.get<TicketPage>(
        apiPath("/tickets", {
          project,
          includeArchived: true,
          sort: "priority",
          limit: 200,
          cursor: pageParam,
        }),
        signal,
      ),
    ...pages,
  });

const LISTS = [
  "tickets",
  "overview",
  "spaces",
  "requests",
  "projects",
  "project",
  "activity",
] as const;
/** Reads again the lists a changed ticket, request or project may appear in. */
export function refreshLists(lists: readonly (typeof LISTS)[number][] = LISTS): void {
  for (const list of lists) void queryClient.invalidateQueries({ queryKey: [list] });
}
/** Reads again every ticket and the lists: something they all show changed its name or went away. */
export function refreshTickets(): void {
  refreshLists();
  void queryClient.invalidateQueries({ queryKey: ["ticket"] });
}
/** Reads again what shows a project that changed, besides its own page. */
export function refreshProjects(): void {
  refreshLists(["projects", "overview"]);
  void queryClient.invalidateQueries({ queryKey: ["ticket"] });
}
/** Shows the project the server answered with, and reads again what else shows it. */
export async function keepProject(project: ProjectDetail): Promise<void> {
  const { queryKey } = projectQuery(project.key);
  // A read still on its way is older than this answer.
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, project);
  refreshProjects();
}
/** Reads a ticket again, with every list it is in. */
export function refreshTicket(key: string): Promise<void> {
  refreshLists();
  return queryClient.invalidateQueries({ queryKey: ticketQuery(key).queryKey });
}
