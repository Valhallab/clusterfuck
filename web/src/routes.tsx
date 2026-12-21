import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { SignedInOnly } from "@/screens/frame.tsx";
import { NotFound } from "@/screens/not-found.tsx";
import { loadMarkdown } from "@/screens/parts.tsx";
import { PATHS } from "@/shell/nav.ts";

// Every screen loads on demand. The ones a signed-in person opens next are fetched ahead, once
// the first is on screen (`loadScreens`), so moving around never waits.
const screens = {
  overview: () => import("@/screens/overview.tsx"),
  tickets: () => import("@/screens/tickets.tsx"),
  ticket: () => import("@/screens/ticket.tsx"),
  inbox: () => import("@/screens/inbox.tsx"),
  projects: () => import("@/screens/projects.tsx"),
  project: () => import("@/screens/project.tsx"),
  settings: () => import("@/screens/settings/settings.tsx"),
};
// The code of the first screen is asked for while the session is read, not after.
const [, first = "", key] = window.location.pathname.split("/");
const FIRST: Partial<Record<string, () => Promise<unknown>>> = {
  "": screens.overview,
  inbox: screens.inbox,
  tickets: key ? screens.ticket : screens.tickets,
  projects: key ? screens.project : screens.projects,
  settings: screens.settings,
};
FIRST[first]?.().catch(() => {});
if (key) loadMarkdown().catch(() => {});

const Overview = lazy(screens.overview);
const Tickets = lazy(screens.tickets);
const Ticket = lazy(screens.ticket);
const Inbox = lazy(screens.inbox);
const Projects = lazy(screens.projects);
const Project = lazy(screens.project);
const Settings = lazy(screens.settings);
const SignIn = lazy(() => import("@/screens/sign-in.tsx"));
const Enroll = lazy(() => import("@/screens/enroll.tsx"));
const Demo = lazy(() => import("@/demo/demo.tsx"));
const DemoSignIn = lazy(() => import("@/demo/demo.tsx").then((m) => ({ default: m.DemoSignIn })));

/** Fetches the code of the other screens while the browser is idle. */
function loadScreens(): void {
  for (const load of [...Object.values(screens), loadMarkdown]) load().catch(() => {});
}

/** The route table: the application behind its sign-in, and the demonstration pages. */
export function AppRoutes() {
  return (
    <Suspense fallback={null}>
      <Routes>
        <Route path="/sign-in" element={<SignIn />} />
        <Route path="/enroll" element={<Enroll />} />
        <Route path={PATHS.demo} element={<Demo />} />
        <Route path={`${PATHS.demo}/sign-in`} element={<DemoSignIn />} />
        <Route element={<SignedInOnly onReady={loadScreens} />}>
          <Route path={PATHS.overview} element={<Overview />} />
          <Route path={PATHS.inbox} element={<Inbox />} />
          <Route path={PATHS.tickets} element={<Tickets />} />
          <Route path={`${PATHS.tickets}/:key`} element={<Ticket />} />
          <Route path={PATHS.projects} element={<Projects />} />
          <Route path={`${PATHS.projects}/:key`} element={<Project />} />
          <Route path={PATHS.settings} element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
