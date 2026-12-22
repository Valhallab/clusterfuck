import { type LucideIcon, Plus, Search, Settings } from "lucide-react";
import { type ReactNode, type RefObject, useEffect, useRef } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigationType } from "react-router";
import { useT } from "@/i18n/index.ts";
import {
  Avatar,
  Brand,
  Count,
  cx,
  Key,
  type KeyVariant,
  Led,
  type LedState,
  Logo,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  SearchTrigger,
} from "@/ui/index.ts";
import { NAV, PATHS } from "./nav.ts";

/** `current`: the list on screen is this space's (the address alone does not say it to a link). */
export type ShellSpace = {
  key: string;
  name: string;
  to: string;
  count?: ReactNode;
  current?: boolean;
};
export type ShellAgent = { name: string; to?: string; state: LedState; since: ReactNode };
/** Something the "+" creates. `note`: its shortcut, at the end of the line. */
export type ShellCreation = {
  icon: LucideIcon;
  label: string;
  note?: ReactNode;
  onSelect?: () => void;
};
export type ShellUser = { name: string; role: string; initials: string };

export type AppShellProps = {
  /** Count shown at the end of a main entry, by path (`PATHS.tickets`...). */
  counts?: Readonly<Record<string, ReactNode>>;
  /** Paths whose count is on the accent and that carry a dot in the phone tab bar ("For you"). */
  hot?: readonly string[];
  spaces?: readonly ShellSpace[];
  agents?: readonly ShellAgent[];
  user?: ShellUser;
  /** Name shown under the product name in the sidebar. */
  organisation?: string;
  /** Opens the search (sidebar field, phone key, and the shortcut the screen binds). */
  onSearch?: () => void;
  /** Shortcut shown in the sidebar search field ("Ctrl K"). */
  searchShortcut?: string;
  /**
   * What the "+" offers (sidebar, phone top bar). Screens put their own main key in their heading.
   */
  creations?: readonly ShellCreation[];
  /** The screen; defaults to the router outlet. */
  children?: ReactNode;
};

const ENTRY =
  "hit flex h-8.5 items-center gap-2.5 rounded-key px-2.5 font-medium text-ink-2 no-underline aria-[current=page]:key-face aria-[current=page]:text-ink";

/**
 * A new screen starts at its top with the focus on it, so the keyboard and screen readers start
 * there. Going back returns to the same place, on the link that had been followed.
 */
function useScreenChange(main: RefObject<HTMLElement | null>) {
  const { pathname, key } = useLocation();
  const back = useNavigationType() === "POP";
  const shown = useRef(pathname);
  const places = useRef(new Map<string, number>());
  useEffect(() => {
    const from = shown.current;
    if (from !== pathname) {
      shown.current = pathname;
      window.scrollTo(0, back ? (places.current.get(key) ?? 0) : 0);
      const followed = back
        ? main.current?.querySelector<HTMLElement>(`a[href="${CSS.escape(from)}"]`)
        : null;
      (followed ?? main.current)?.focus({ preventScroll: true });
    }
    const keep = () => places.current.set(key, window.scrollY);
    window.addEventListener("scroll", keep, { passive: true });
    return () => window.removeEventListener("scroll", keep);
  }, [pathname, key, back, main]);
}

/**
 * The frame of the application: sidebar on wide screens; top bar and fixed tab bar at 860 px and
 * below. It shows what it is given and fetches nothing.
 */
export function AppShell({
  counts,
  hot = [],
  spaces = [],
  agents = [],
  user,
  organisation,
  onSearch,
  searchShortcut,
  creations = [],
  children,
}: AppShellProps) {
  const t = useT();
  const create = (variant: KeyVariant) =>
    creations.length > 0 && (
      <Menu>
        <MenuTrigger>
          <Key iconOnly variant={variant} aria-label={t("action.create")}>
            <Plus aria-hidden />
          </Key>
        </MenuTrigger>
        <MenuContent align="end">
          {creations.map((creation) => (
            <MenuItem
              key={creation.label}
              icon={<creation.icon aria-hidden />}
              note={creation.note}
              onSelect={creation.onSelect}
            >
              {creation.label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    );
  const main = useRef<HTMLElement>(null);
  useScreenChange(main);
  return (
    <div className="grid min-h-dvh grid-cols-[var(--side)_minmax(0,1fr)] phone:grid-cols-1">
      <a
        href="#main"
        className="key-face fixed top-2 left-2 z-50 inline-flex min-h-8.5 -translate-y-20 items-center rounded-key px-3 font-medium text-ink focus-visible:translate-y-0 coarse:min-h-11"
      >
        {t("app.skipToContent")}
      </a>

      <aside className="sticky top-0 flex h-dvh flex-col gap-4.5 overflow-y-auto pt-4.5 pr-3.5 pb-3.5 pl-4.5 phone:hidden">
        <Brand organisation={organisation} />
        <div className="flex items-center gap-2">
          <SearchTrigger onClick={onSearch} shortcut={searchShortcut} className="min-w-0 flex-1" />
          {create("plain")}
        </div>
        <nav aria-label={t("nav.main")} className="flex flex-col gap-0.5">
          {NAV.filter((entry) => entry.sidebar).map((entry) => (
            <NavLink key={entry.to} to={entry.to} end={entry.end} className={ENTRY}>
              <entry.icon aria-hidden />
              {t(entry.label)}
              {counts?.[entry.to] !== undefined && (
                <Count hot={hot.includes(entry.to)}>{counts[entry.to]}</Count>
              )}
            </NavLink>
          ))}
        </nav>
        {spaces.length > 0 && (
          <nav aria-label={t("nav.spaces")} className="flex flex-col gap-0.5">
            <h2 className="px-2.5 pb-1.5 text-2xs font-medium text-ink-3">{t("nav.spaces")}</h2>
            {spaces.map((space) => (
              <Link
                key={space.key}
                to={space.to}
                aria-current={space.current ? "page" : undefined}
                className={ENTRY}
              >
                <span aria-hidden className="min-w-5.5 flex-none font-mono text-mono text-ink-3">
                  {space.key}
                </span>
                <span className="truncate">{space.name}</span>
                {space.count !== undefined && <Count>{space.count}</Count>}
              </Link>
            ))}
          </nav>
        )}
        {agents.length > 0 && (
          <nav aria-label={t("nav.agents")} className="flex flex-col gap-0.5">
            <h2 className="px-2.5 pb-1.5 text-2xs font-medium text-ink-3">{t("nav.agents")}</h2>
            {agents.map((agent) => {
              const body = (
                <>
                  <Led state={agent.state} />
                  <span className="truncate">{agent.name}</span>
                  <Count>{agent.since}</Count>
                </>
              );
              return agent.to ? (
                <NavLink key={agent.name} to={agent.to} className={ENTRY}>
                  {body}
                </NavLink>
              ) : (
                <div key={agent.name} className={cx(ENTRY, "cursor-default")}>
                  {body}
                </div>
              );
            })}
          </nav>
        )}
        {user && (
          <NavLink
            to={PATHS.settings}
            className="raised pressable mt-auto flex items-center gap-2.5 rounded-card px-2.5 py-2 text-ink no-underline"
          >
            <Avatar initials={user.initials} />
            <span className="min-w-0 flex-1">
              <b className="block truncate leading-tight font-semibold">{user.name}</b>
              <small className="text-2xs text-ink-3">{user.role}</small>
            </span>
            <Settings aria-hidden className="text-ink-3" />
            <span className="sr-only">{t("nav.settings")}</span>
          </NavLink>
        )}
      </aside>

      <div className="min-w-0 pt-4.5 pr-5.5 pb-10 pl-2 phone:px-3 phone:pt-2 phone:pb-[calc(88px+env(safe-area-inset-bottom))]">
        <header className="hidden items-center gap-2.5 px-0.5 pt-2 pb-1.5 phone:flex">
          <Logo />
          <b className="text-lg font-semibold">{t("app.name")}</b>
          <span className="flex-1" />
          <Key iconOnly aria-label={t("action.search")} onClick={onSearch}>
            <Search aria-hidden />
          </Key>
          {create("primary")}
        </header>
        <main ref={main} id="main" tabIndex={-1} className="outline-none">
          {children ?? <Outlet />}
        </main>
      </div>

      <nav
        aria-label={t("nav.main")}
        className="raised fixed inset-x-2.5 bottom-[calc(10px+env(safe-area-inset-bottom))] z-40 hidden grid-cols-5 rounded-panel p-1.25 phone:grid"
      >
        {NAV.map((entry) => (
          <NavLink
            key={entry.to}
            to={entry.to}
            end={entry.end}
            className="relative grid min-h-11 justify-items-center gap-0.75 rounded-tab pt-1.75 pb-1.5 text-mono font-medium text-ink-3 no-underline aria-[current=page]:key-face aria-[current=page]:text-ink"
          >
            <entry.icon aria-hidden />
            {t(entry.short)}
            {hot.includes(entry.to) && (
              <span className="tab-pip absolute top-1.25 left-[calc(50%+7px)] size-1.75 rounded-full bg-accent">
                <span className="sr-only">, {t("nav.pending")}</span>
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
