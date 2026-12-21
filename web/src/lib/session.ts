/** Who is signed in. The session itself is a cookie the page cannot read. */
import { queryOptions, useQuery } from "@tanstack/react-query";
import type { SessionState, SignedIn } from "#shared/auth.ts";
import { api, onSignedOut } from "./api.ts";
import { forgetDrafts } from "./drafts.ts";
import { applyPreferences, stopSavingPreferences } from "./preferences.ts";
import { queryClient } from "./query.ts";

export const sessionQuery = queryOptions({
  queryKey: ["session"],
  queryFn: async ({ signal }) => {
    const session = await api.get<SessionState>("/auth/session", signal);
    if (session.state === "signed_in") applyPreferences(session.preferences);
    return session;
  },
  // Any refused read says when the session is over: no need to ask again.
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
});

export const useSession = () => useQuery(sessionQuery);

/** The account on screen; only for what is shown behind the session guard. */
export function useAccount(): SignedIn["account"] | undefined {
  const { data } = useSession();
  return data?.state === "signed_in" ? data.account : undefined;
}

/** Opens the application after a sign-in, with the account's preferences. */
export function enter(session: SignedIn): void {
  applyPreferences(session.preferences);
  queryClient.setQueryData(sessionQuery.queryKey, session);
}

function leave(): void {
  stopSavingPreferences();
  queryClient.setQueryData(sessionQuery.queryKey, { state: "signed_out" });
}

/** Signs out, and forgets everything read from the server and every text being written. */
export async function signOut(): Promise<void> {
  await api.post("/auth/logout");
  forgetDrafts();
  leave();
}

/** What another person must not find on this page once nobody is signed in. */
export function forgetData(): void {
  queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== "session" });
  queryClient.getMutationCache().clear();
}

// A refused request on a page opened long ago: back to the sign-in, the address is kept there.
onSignedOut(() => {
  if (queryClient.getQueryData(sessionQuery.queryKey)?.state === "signed_in") leave();
});
