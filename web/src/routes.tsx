import { type ComponentType, lazy, Suspense, useState } from "react";
import { Route, Routes } from "react-router";
import { readFrame, SignedInOnly } from "@/screens/frame.tsx";
import { NotFound } from "@/screens/not-found.tsx";
import { loadMarkdown } from "@/screens/parts.tsx";
import { PATHS } from "@/shell/nav.ts";

/** What `loadScreens` fetches ahead: the code of every screen, and of the long texts. */
const later: (() => Promise<unknown>)[] = [loadMarkdown];

/**
 * A screen whose code loads on demand (`load` asks for it ahead). Code that is already there is
 * shown at once, with the frame around it: `lazy` alone always shows the frame empty first.
 */
function screen(read: () => Promise<{ default: ComponentType }>) {
  let Loaded: ComponentType | undefined;
  const load = () =>
    read().then((module) => {
      Loaded = module.default;
      return module;
    });
  later.push(load);
  const Lazy = lazy(load);
  // biome-ignore lint/correctness/noComponentHookFactories: made once for each screen, below
  function Screen() {
    // Chosen as the screen opens: changing it later would start the screen again.
    const [Now] = useState(() => Loaded);
    return Now ? <Now /> : <Lazy />;
  }
  return Object.assign(Screen, { load });
}

// Every screen loads on demand. The ones a signed-in person opens next are fetched ahead, once
// the first is on screen (`loadScreens`), so moving around never waits.
const Overview = screen(() => import("@/screens/overview.tsx"));
const Tickets = screen(() => import("@/screens/tickets.tsx"));
const Ticket = screen(() => import("@/screens/ticket.tsx"));
const Inbox = screen(() => import("@/screens/inbox.tsx"));
const Projects = screen(() => import("@/screens/projects.tsx"));
const Project = screen(() => import("@/screens/project.tsx"));
const Settings = screen(() => import("@/screens/settings/settings.tsx"));

/** Asks for the code of the screen at an address of the application. */
function loadScreen(address: string): Promise<unknown> {
  const [, first = "", key] = new URL(address, window.location.origin).pathname.split("/");
  const at: Partial<Record<string, { load: () => Promise<unknown> }>> = {
    "": Overview,
    inbox: Inbox,
    tickets: key ? Ticket : Tickets,
    projects: key ? Project : Projects,
    settings: Settings,
  };
  // (Its own entries only: `/constructor` is an address like any other.)
  return Promise.all([Object.hasOwn(at, first) && at[first]?.load(), key && loadMarkdown()]);
}
// The code of the first screen is asked for while the session is read, not after.
loadScreen(window.location.href).catch(() => {});

/**
 * What the page at `address` shows first, read before a sign-in turns to it: the code of its
 * screen, and what the frame around every screen reads. The page is then whole when it appears.
 */
export const readAhead = (address: string): Promise<unknown> =>
  Promise.all([loadScreen(address), readFrame()]);

const SignIn = lazy(() => import("@/screens/sign-in.tsx"));
const Enroll = lazy(() => import("@/screens/enroll.tsx"));
const Demo = lazy(() => import("@/demo/demo.tsx"));
const DemoSignIn = lazy(() => import("@/demo/demo.tsx").then((m) => ({ default: m.DemoSignIn })));

/** Fetches the code of the other screens while the browser is idle. */
function loadScreens(): void {
  for (const load of later) load().catch(() => {});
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
