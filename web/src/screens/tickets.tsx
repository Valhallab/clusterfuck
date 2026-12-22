import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  ArrowDownWideNarrow,
  CircleDashed,
  FolderKanban,
  Layers,
  Plus,
  Signal,
  Tag as TagIcon,
  X,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router";
import type { TicketState } from "#shared/common.ts";
import { useT } from "@/i18n/index.ts";
import { LIST_STATES, MAX, OPEN_STATES, PRIORITIES, SORTS } from "@/lib/constants.ts";
import {
  countTickets,
  DEFAULT_FILTERS,
  type Filters,
  hasOpenStates,
  isNarrowed,
  readFilters,
  writeFilters,
} from "@/lib/filters.ts";
import {
  labelsQuery,
  overviewQuery,
  projectsQuery,
  spacesQuery,
  ticketsQuery,
} from "@/lib/query.ts";
import { useSettled } from "@/lib/settled.ts";
import { useShortcuts, useSingleKeys } from "@/lib/shortcuts.ts";
import {
  Chip,
  Empty,
  Kbd,
  Key,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  PageHead,
  Panel,
  PriorityGlyph,
  Rows,
  SearchField,
  SelectMenu,
  StateGlyph,
  Tag,
  Toolbar,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { FirstSpace } from "./first-space.tsx";
import { MoreKey, Unread, useTitle } from "./parts.tsx";
import { ListEditing } from "./ticket-actions.tsx";
import { idChars, rowsOf, TicketGroup } from "./ticket-rows.tsx";

/** Several choices of a filter, with their number on the key. */
function FilterMenu<T extends string>({
  icon,
  label,
  all,
  chosen,
  count = chosen.length,
  onChange,
  children,
}: {
  icon: ReactNode;
  label: string;
  all: readonly { value: T; label: ReactNode }[];
  chosen: readonly T[];
  /** Number shown on the key (none for the usual choice). */
  count?: number;
  onChange: (chosen: T[]) => void;
  /** Quick choices, above the list. */
  children?: ReactNode;
}) {
  return (
    <Menu>
      <MenuTrigger>
        <Key size="sm">
          {icon}
          {label}
          {count > 0 && <Chip>{count}</Chip>}
        </Key>
      </MenuTrigger>
      <MenuContent>
        {children}
        {all.map((option) => (
          <MenuCheckItem
            key={option.value}
            checked={chosen.includes(option.value)}
            onCheckedChange={(on) =>
              onChange(
                on ? [...chosen, option.value] : chosen.filter((value) => value !== option.value),
              )
            }
          >
            {option.label}
          </MenuCheckItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

function Filter({
  filters,
  change,
}: {
  filters: Filters;
  change: (patch: Partial<Filters>) => void;
}) {
  const t = useT();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const { data: labels = [] } = useQuery(labelsQuery);
  const { data: projects = [] } = useQuery(projectsQuery);
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState(filters.text);
  const settled = useSettled(text, 250);
  const sent = useRef(filters.text);

  // The address changes once the typing pauses; an address changed elsewhere fills the field.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the typed text settles
  useEffect(() => {
    if (settled === sent.current) return;
    sent.current = settled;
    change({ text: settled });
  }, [settled]);
  useEffect(() => {
    if (filters.text === sent.current) return;
    sent.current = filters.text;
    setText(filters.text);
  }, [filters.text]);
  useShortcuts({
    "/": () => field.current?.focus(),
  });

  const project = projects.find((item) => item.key === filters.project);
  const usual = !isNarrowed(filters) && hasOpenStates(filters) && filters.space.length === 0;
  return (
    <Toolbar role="search">
      <SearchField
        ref={field}
        label={t("tickets.filter")}
        maxLength={MAX.search}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      {spaces.length > 1 && (
        <FilterMenu
          icon={<Layers aria-hidden />}
          label={t("field.space")}
          all={spaces.map((space) => ({ value: space.key, label: space.name }))}
          chosen={filters.space}
          onChange={(space) => change({ space })}
        />
      )}
      <FilterMenu<TicketState>
        icon={<CircleDashed aria-hidden />}
        label={t("field.state")}
        all={LIST_STATES.map((state) => ({
          value: state,
          label: (
            <span className="flex items-center gap-2.5">
              <StateGlyph state={state} decorative />
              {t(`state.${state}`)}
            </span>
          ),
        }))}
        chosen={filters.state}
        count={hasOpenStates(filters) ? 0 : filters.state.length}
        // Without any state there would be nothing to show: back to the open ones.
        onChange={(state) => change({ state: state.length > 0 ? state : [...OPEN_STATES] })}
      >
        <MenuItem onSelect={() => change({ state: [...OPEN_STATES] })}>
          {t("tickets.state.open")}
        </MenuItem>
        <MenuItem onSelect={() => change({ state: [...LIST_STATES] })}>
          {t("tickets.state.all")}
        </MenuItem>
        <MenuSeparator />
      </FilterMenu>
      <FilterMenu
        icon={<Signal aria-hidden />}
        label={t("field.priority")}
        all={PRIORITIES.map((priority) => ({
          value: priority,
          label: (
            <span className="flex items-center gap-2.5">
              <PriorityGlyph priority={priority} decorative />
              {t(`priority.${priority}`)}
            </span>
          ),
        }))}
        chosen={filters.priority}
        onChange={(priority) => change({ priority })}
      />
      {labels.length > 0 && (
        <FilterMenu
          icon={<TagIcon aria-hidden />}
          label={t("field.label")}
          all={labels.map((label) => ({
            value: label.name,
            label: <Tag color={label.color}>{label.name}</Tag>,
          }))}
          chosen={filters.label}
          onChange={(label) => change({ label })}
        />
      )}
      {projects.length > 0 && (
        <SelectMenu
          aria-label={t("field.project")}
          size="sm"
          className="max-w-60"
          value={filters.project ?? ""}
          onValueChange={(key) => change({ project: key || null })}
          options={[
            {
              value: "",
              label: t(filters.project ? "tickets.allProjects" : "field.project"),
              icon: <FolderKanban aria-hidden />,
            },
            ...(filters.project && !project
              ? [{ value: filters.project, label: filters.project }]
              : []),
            ...projects.map((item) => ({ value: item.key, label: item.name })),
          ]}
        />
      )}
      <SelectMenu
        aria-label={t("tickets.sort")}
        size="sm"
        value={filters.sort}
        onValueChange={(sort) => change({ sort })}
        options={SORTS.map((sort) => ({
          value: sort,
          label: t(`tickets.sort.${sort}`),
          icon: sort === filters.sort ? <ArrowDownWideNarrow aria-hidden /> : undefined,
        }))}
      />
      {!usual && (
        <Key size="sm" onClick={() => change({ ...DEFAULT_FILTERS, sort: filters.sort })}>
          <X aria-hidden />
          {t("tickets.clear")}
        </Key>
      )}
    </Toolbar>
  );
}

/**
 * One read per state on screen, each with its own pages. While they are read again after a
 * change of state, a ticket is in two of them for a moment: it shows once.
 */
function useGroups(filters: Filters) {
  const { state: states, ...rest } = filters;
  const seen = new Set<string>();
  return LIST_STATES.map((state) => ({
    state,
    shown: states.includes(state),
    // biome-ignore lint/correctness/useHookAtTopLevel: a constant list, always in the same order
    query: useInfiniteQuery({ ...ticketsQuery(rest, state), enabled: states.includes(state) }),
  }))
    .filter((group) => group.shown)
    .map((group) => ({
      ...group,
      tickets: rowsOf(group.query.data).filter((ticket) => {
        const first = !seen.has(ticket.key);
        seen.add(ticket.key);
        return first;
      }),
    }));
}

/** J and K, or the arrows, move from ticket to ticket; Enter opens the one with the focus. */
function useListKeys() {
  const move = (step: 1 | -1) => (event: KeyboardEvent) => {
    const rows = [...document.querySelectorAll<HTMLElement>("a[data-ticket]")];
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const arrow = event.key.startsWith("Arrow");
    // The arrows scroll the page until a ticket has the focus.
    if (arrow && at < 0) return;
    event.preventDefault();
    const next = rows[at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + step))];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  };
  useShortcuts({
    j: move(1),
    k: move(-1),
    ArrowDown: move(1),
    ArrowUp: move(-1),
  });
}

function Hints() {
  const t = useT();
  if (!useSingleKeys()) return null;
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 px-2 text-xs text-ink-3 phone:hidden coarse:hidden">
      {(
        [
          ["J", "tickets.keys.next"],
          ["K", "tickets.keys.previous"],
          ["Enter", "tickets.keys.open"],
          ["X", "tickets.keys.select"],
          ["C", "action.newTicket"],
          ["/", "tickets.keys.filter"],
        ] as const
      ).map(([key, label]) => (
        <span key={key} className="inline-flex items-center gap-1.5">
          <Kbd>{key}</Kbd>
          {t(label)}
        </span>
      ))}
    </p>
  );
}

/** The ticket list, grouped by state; its filters and its order are in the address. */
export default function Tickets() {
  const t = useT();
  const frame = useFrame();
  const [params, setParams] = useSearchParams();
  const filters = readFilters(params);
  const { data: spaces } = useQuery(spacesQuery);
  const { data: overview } = useQuery(overviewQuery);
  const groups = useGroups(filters);
  const shown = groups.flatMap((group) => group.tickets);
  useListKeys();

  const only = filters.space.length === 1 ? filters.space[0] : undefined;
  const title = spaces?.find((space) => space.key === only)?.name ?? t("nav.tickets");
  useTitle(title);

  const change = (patch: Partial<Filters>) =>
    setParams(writeFilters({ ...filters, ...patch }), { replace: true });

  const narrowed = isNarrowed(filters);
  const filtered = narrowed || !hasOpenStates(filters);
  const exact = (states?: readonly TicketState[]) =>
    overview && countTickets(overview.counts, states, filters.space);
  const open = exact();

  // The failed one first: the others would wait for ever.
  const missing =
    groups.find((group) => group.query.isError && !group.query.data) ??
    groups.find((group) => !group.query.data);
  const filled = groups.filter((group) => group.tickets.length > 0);
  const create = () => frame.create({ space: only, project: filters.project ?? undefined });
  if (spaces?.length === 0) return <FirstSpace />;
  return (
    <>
      <PageHead title={title} subtitle={open === undefined ? " " : t.plural("tickets.open", open)}>
        <Key variant="primary" className="phone:hidden" onClick={create}>
          <Plus aria-hidden />
          {t("action.newTicket")}
        </Key>
      </PageHead>
      {/* Nothing is selected in a list that is not shown; it comes back with the list. */}
      <ListEditing shown={missing ? [] : shown}>
        {missing ? (
          <Unread query={missing.query} className="min-h-120" />
        ) : (
          <Panel aria-busy={groups.some((group) => group.query.isPlaceholderData)}>
            <Filter filters={filters} change={change} />
            {filled.length === 0 ? (
              <Empty
                title={t(filtered ? "tickets.none" : "tickets.allDone")}
                action={
                  filtered ? (
                    <Key onClick={() => change({ ...DEFAULT_FILTERS, space: filters.space })}>
                      {t("tickets.clear")}
                    </Key>
                  ) : (
                    <Key onClick={create}>
                      <Plus aria-hidden />
                      {t("action.newTicket")}
                    </Key>
                  )
                }
              >
                {t(filtered ? "tickets.none.text" : "tickets.allDone.text")}
              </Empty>
            ) : (
              <Rows idChars={idChars(shown)}>
                {filled.map(({ state, query, tickets }) => {
                  const count = narrowed ? undefined : exact([state]);
                  return (
                    <Fragment key={state}>
                      <TicketGroup
                        state={state}
                        level={2}
                        tickets={tickets}
                        count={count ?? `${tickets.length}${query.hasNextPage ? "+" : ""}`}
                        withProject={!filters.project}
                      />
                      <MoreKey query={query} label={t("tickets.showMore")} className="px-2 py-2" />
                    </Fragment>
                  );
                })}
              </Rows>
            )}
          </Panel>
        )}
      </ListEditing>
      <Hints />
    </>
  );
}
