import { FolderKanban, Inbox, LayoutGrid, List, type LucideIcon, Settings } from "lucide-react";
import type { MessageKey } from "@/i18n/index.ts";

/** Paths of the main screens. Screens and links take them from here. */
export const PATHS = {
  overview: "/",
  inbox: "/inbox",
  tickets: "/tickets",
  projects: "/projects",
  settings: "/settings",
  demo: "/demo",
} as const;
export const ticketPath = (key: string) => `${PATHS.tickets}/${key}`;
/** Path of a ticket ("NV-12") or of a project ("P-NV-3"). */
export const keyPath = (key: string) =>
  key.startsWith("P-") ? `${PATHS.projects}/${key}` : ticketPath(key);

export type NavEntry = {
  to: string;
  /** Dictionary key of the name in the sidebar. */
  label: MessageKey;
  /** Dictionary key of the shorter name under the icon of the phone tab bar. */
  short: MessageKey;
  icon: LucideIcon;
  /** The route matches only this exact path (the overview). */
  end?: boolean;
  /** Listed in the sidebar (settings are reached from the account block there). */
  sidebar: boolean;
};

/** The main entries, in order: the sidebar shows those marked `sidebar`, the tab bar all five. */
export const NAV: readonly NavEntry[] = [
  {
    to: PATHS.overview,
    label: "nav.overview",
    short: "nav.overview.short",
    icon: LayoutGrid,
    end: true,
    sidebar: true,
  },
  { to: PATHS.inbox, label: "nav.inbox", short: "nav.inbox.short", icon: Inbox, sidebar: true },
  {
    to: PATHS.tickets,
    label: "nav.tickets",
    short: "nav.tickets.short",
    icon: List,
    sidebar: true,
  },
  {
    to: PATHS.projects,
    label: "nav.projects",
    short: "nav.projects.short",
    icon: FolderKanban,
    sidebar: true,
  },
  {
    to: PATHS.settings,
    label: "nav.settings",
    short: "nav.settings.short",
    icon: Settings,
    sidebar: false,
  },
];
