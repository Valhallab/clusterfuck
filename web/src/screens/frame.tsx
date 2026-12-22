import { useQuery } from "@tanstack/react-query";
import { FolderKanban, Layers, List, Tag } from "lucide-react";
import { Component, lazy, type ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import type { SignedIn } from "#shared/auth.ts";
import { useT } from "@/i18n/index.ts";
import { useReport } from "@/lib/changes.ts";
import { countTickets, ticketsPath } from "@/lib/filters.ts";
import { onPreferencesError } from "@/lib/preferences.ts";
import { overviewQuery, queryClient, spacesQuery } from "@/lib/query.ts";
import { cancelIdentityRequest, useIdentityRequest } from "@/lib/reauth.ts";
import { useSession } from "@/lib/session.ts";
import { searchKeys, useShortcuts, useSingleKeys } from "@/lib/shortcuts.ts";
import { useNow } from "@/lib/time.ts";
import { AppShell } from "@/shell/app-shell.tsx";
import { PATHS } from "@/shell/nav.ts";
import { Empty, Key, Panel } from "@/ui/index.ts";
import { type Adding, FrameContext, type NewTicketDefaults } from "./actions.ts";
import { recentAgents } from "./agents.ts";
import { Notices } from "./notices.tsx";
import { initials, SessionProblem } from "./parts.tsx";

const loadNewTicket = () => import("./new-ticket.tsx");
const loadNewProject = () => import("./new-project.tsx");
const loadSearch = () => import("./search.tsx");
const NewTicket = lazy(loadNewTicket);
const NewProject = lazy(loadNewProject);
const NewSpace = lazy(() => import("./spaces.tsx").then((m) => ({ default: m.NewSpace })));
const LabelWindow = lazy(() =>
  import("./label-window.tsx").then((m) => ({ default: m.LabelWindow })),
);
const Search = lazy(loadSearch);
const ConfirmIdentity = lazy(() =>
  import("./confirm-identity.tsx").then((m) => ({ default: m.ConfirmIdentity })),
);

/** Nothing of the application shows before the session is known; without one, the sign-in. */
export function SignedInOnly({ onReady }: { onReady: () => void }) {
  const session = useSession();
  const { pathname, search, hash } = useLocation();
  if (session.isPending) return null;
  if (!session.data) return <SessionProblem session={session} />;
  if (session.data.state !== "signed_in") {
    const here = pathname + search + hash;
    return (
      <Navigate
        to={here === "/" ? "/sign-in" : `/sign-in?next=${encodeURIComponent(here)}`}
        replace
      />
    );
  }
  return <Frame account={session.data.account} onReady={onReady} />;
}

/** Reads what the frame shows around every screen, ahead of it. */
export const readFrame = (): Promise<unknown> =>
  Promise.all([queryClient.prefetchQuery(overviewQuery), queryClient.prefetchQuery(spacesQuery)]);

/**
 * The place of one window. Each has its own: waiting for the code of one takes everything in the
 * same place off the screen, and the window behind would blink and lose its focus.
 */
const Alone = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={null}>{children}</Suspense>
);

/** The application around the screens: sidebar, search, new ticket, messages. */
function Frame({ account, onReady }: { account: SignedIn["account"]; onReady: () => void }) {
  const t = useT();
  const now = useNow();
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const { data: overview } = useQuery({ ...overviewQuery, refetchInterval: 60_000 });
  const { data: spaces } = useQuery(spacesQuery);
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState<NewTicketDefaults | null>(null);
  // On its own: a label is also made from the window of a new ticket, which stays open behind.
  const [adding, setAdding] = useState<Adding | null>(null);
  const confirming = useIdentityRequest() !== null;
  const singleKeys = useSingleKeys();

  const listed = pathname === PATHS.tickets ? params.getAll("space") : [];
  const only = listed.length === 1 ? listed[0]?.toUpperCase() : undefined;
  const actions = useMemo(
    () => ({
      create: (defaults: NewTicketDefaults = {}) => setCreating(defaults),
      add: setAdding,
    }),
    [],
  );
  const search = () => setSearching(true);
  const create = () => actions.create(only ? { space: only } : {});
  useShortcuts({ "mod+k": search, c: create });

  const report = useReport();
  useEffect(() => onPreferencesError(report));

  // The rest of the application, once this screen has what it shows. The windows opened from the
  // keyboard too: what is typed right after must find their field.
  const ready = overview !== undefined;
  useEffect(() => {
    if (!ready) return;
    onReady();
    for (const load of [loadSearch, loadNewTicket, loadNewProject]) load().catch(() => {});
  }, [ready, onReady]);

  // Tickets and projects are kept in spaces: without any, that comes first.
  const homeless = spaces?.length === 0 && (creating !== null || adding?.what === "project");
  const closeAll = () => {
    setCreating(null);
    setAdding(null);
  };
  const waiting = overview?.openRequests.count ?? 0;
  const open = overview && countTickets(overview.counts);
  return (
    <FrameContext value={actions}>
      <AppShell
        counts={{
          ...(waiting > 0 ? { [PATHS.inbox]: waiting } : {}),
          ...(open === undefined ? {} : { [PATHS.tickets]: open }),
          ...(overview ? { [PATHS.projects]: overview.projects.length } : {}),
        }}
        hot={waiting > 0 ? [PATHS.inbox] : []}
        spaces={spaces?.map((space) => ({
          key: space.key,
          name: space.name,
          to: ticketsPath({ space: [space.key] }),
          count: space.openCount,
          current: space.key === only,
        }))}
        agents={overview ? recentAgents(overview.agentActivity, now, t.language) : []}
        user={{ name: account.name, role: t("role.owner"), initials: initials(account.name) }}
        onSearch={search}
        searchShortcut={searchKeys()}
        creations={[
          {
            icon: List,
            label: t("action.newTicket"),
            // (Its shortcut: there are no keys on a phone.)
            note: singleKeys && <span className="coarse:hidden">C</span>,
            onSelect: create,
          },
          {
            icon: FolderKanban,
            label: t("action.newProject"),
            onSelect: () => setAdding({ what: "project", space: only }),
          },
          {
            icon: Layers,
            label: t("action.newSpace"),
            onSelect: () => setAdding({ what: "space" }),
          },
          { icon: Tag, label: t("action.newLabel"), onSelect: () => setAdding({ what: "label" }) },
        ]}
      >
        <ScreenBoundary key={pathname}>
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </ScreenBoundary>
      </AppShell>
      <Alone>{searching && <Search onClose={() => setSearching(false)} />}</Alone>
      <Alone>{homeless && <NewSpace first onClose={closeAll} />}</Alone>
      <Alone>
        {creating && !homeless && (
          <NewTicket defaults={creating} onClose={() => setCreating(null)} />
        )}
      </Alone>
      <Alone>
        {adding?.what === "project" && !homeless && (
          <NewProject space={adding.space} onClose={() => setAdding(null)} />
        )}
      </Alone>
      <Alone>{adding?.what === "space" && <NewSpace onClose={() => setAdding(null)} />}</Alone>
      <Alone>
        {adding?.what === "label" && (
          <LabelWindow onSaved={adding.onMade} onClose={() => setAdding(null)} />
        )}
      </Alone>
      <Alone>{confirming && <ConfirmIdentity />}</Alone>
      <Notices />
    </FrameContext>
  );
}

function Broken() {
  const t = useT();
  return (
    <Panel role="alert" className="mt-2">
      <Empty
        title={t("screen.broken.title")}
        action={<Key onClick={() => window.location.reload()}>{t("screen.broken.reload")}</Key>}
      >
        {t("screen.broken.text")}
      </Empty>
    </Panel>
  );
}

/**
 * A screen that could not be loaded (a new version was just installed) or that failed: the rest
 * of the application stays.
 */
class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  // Another address, or the end of the session: a sensitive action must not run out of sight.
  override componentWillUnmount() {
    cancelIdentityRequest();
  }
  override render() {
    return this.state.failed ? <Broken /> : this.props.children;
  }
}
