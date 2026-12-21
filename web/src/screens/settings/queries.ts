/** What the settings read. Loaded with them, not with the first display. */
import { infiniteQueryOptions, type QueryKey, queryOptions } from "@tanstack/react-query";
import type { AccountInfo, AuthEvent, SessionInfo, TokenInfo } from "#shared/auth.ts";
import { api } from "@/lib/api.ts";
import { queryClient } from "@/lib/query.ts";

export const accountQuery = queryOptions({
  queryKey: ["account"],
  queryFn: ({ signal }) => api.get<AccountInfo>("/auth/account", signal),
});
export const sessionsQuery = queryOptions({
  queryKey: ["sessions"],
  queryFn: async ({ signal }) =>
    (await api.get<{ sessions: SessionInfo[] }>("/auth/sessions", signal)).sessions,
});
export const tokensQuery = queryOptions({
  queryKey: ["tokens"],
  queryFn: async ({ signal }) =>
    (await api.get<{ tokens: TokenInfo[] }>("/auth/tokens", signal)).tokens,
});
export const eventsQuery = infiniteQueryOptions({
  queryKey: ["events"],
  queryFn: ({ signal, pageParam }) =>
    api.get<{ events: AuthEvent[]; nextCursor: string | null }>(
      `/auth/events?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      signal,
    ),
  initialPageParam: null as string | null,
  getNextPageParam: (last) => last.nextCursor,
});

/** Reads again what a change of access touched, and the log where it is now written. */
export async function refreshAccess({ queryKey }: { queryKey: QueryKey }): Promise<void> {
  void queryClient.invalidateQueries({ queryKey: eventsQuery.queryKey });
  await queryClient.invalidateQueries({ queryKey });
}
