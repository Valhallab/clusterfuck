/**
 * What a list lets change on its tickets without opening them. One list of entries serves the key
 * at the end of a row, the right-click on a row and the bar of a selection.
 */
import { useIsFetching, useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArrowUpRight,
  CircleDashed,
  FolderKanban,
  Link2,
  ListChecks,
  Pencil,
  Signal,
  Tag as TagIcon,
  UserRound,
  X,
} from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { Label } from "#shared/labels.ts";
import type { TicketRow as Ticket } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { type RowsChange, useRowsChange } from "@/lib/changes.ts";
import { copyLink } from "@/lib/clipboard.ts";
import { actorsQuery, labelsQuery, projectsQuery } from "@/lib/query.ts";
import { useShortcuts } from "@/lib/shortcuts.ts";
import { ticketPath } from "@/shell/nav.ts";
import {
  Key,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuLabel,
  type MenuOption,
  MenuOptions,
  MenuSeparator,
  MenuSub,
  MenuTrigger,
  SelectionBar,
  Tag,
} from "@/ui/index.ts";
import { useRemoval } from "./confirm-removal.tsx";
import { Who } from "./parts.tsx";
import { priorityOptions, projectOptions, stateOptions } from "./ticket-fields.tsx";

// ---------- what a list gives its rows ----------

type Selection = {
  /** The selected tickets, in the order of the list. */
  tickets: readonly Ticket[];
  has: (key: string) => boolean;
  /** Ticks or unticks a ticket; with `range`, every ticket from the last one ticked to it. */
  toggle: (key: string, range?: boolean) => void;
  set: (keys: readonly string[], on: boolean) => void;
  clear: () => void;
};

type Editing = {
  selection: Selection;
  change: (change: RowsChange) => Promise<void>;
  /** Archives at once a single ticket, several after a question. */
  archive: (tickets: readonly Ticket[]) => void;
};
const Editing = createContext<Editing | null>(null);

/** The editing of the list around; without one, rows are only read. */
export const useEditing = () => useContext(Editing);

function useList(): Editing {
  const editing = useEditing();
  if (!editing) throw new Error("Not in a list that can be changed");
  return editing;
}

/** A selection among the tickets on screen: one that leaves the screen leaves the selection. */
function useSelection(shown: readonly Ticket[]): Selection {
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const last = useRef<string | undefined>(undefined);
  const tickets = keys.size > 0 ? shown.filter((ticket) => keys.has(ticket.key)) : [];
  // Not while the lists are read again: a ticket that changes group is in none for a moment.
  const reading = useIsFetching({ queryKey: ["tickets"] }) > 0;
  useEffect(() => {
    if (!reading && tickets.length < keys.size)
      setKeys(new Set(tickets.map((ticket) => ticket.key)));
  });
  const set: Selection["set"] = (changed, on) =>
    setKeys((before) => {
      const next = new Set(before);
      for (const key of changed) on ? next.add(key) : next.delete(key);
      return next;
    });
  return {
    tickets,
    has: (key) => keys.has(key),
    toggle: (key, range) => {
      const order = shown.map((ticket) => ticket.key);
      const [from, to] = [order.indexOf(last.current ?? ""), order.indexOf(key)];
      last.current = key;
      if (range && from >= 0 && to >= 0)
        set(order.slice(Math.min(from, to), Math.max(from, to) + 1), true);
      else set([key], !keys.has(key));
    },
    set,
    clear: () => setKeys(new Set()),
  };
}

/**
 * Around a list of tickets: its rows can be selected and changed without being opened. X selects
 * the ticket that has the focus, Escape empties the selection, and a bar shows while there is
 * one. Put it around the whole screen of the list, not inside its rows.
 */
export function ListEditing({
  shown,
  children,
}: {
  /** The tickets on screen, in their order. */
  shown: readonly Ticket[];
  children: ReactNode;
}) {
  const t = useT();
  const selection = useSelection(shown);
  const change = useRowsChange();
  const removal = useRemoval();
  useShortcuts({
    x: () => {
      const key = (document.activeElement as HTMLElement | null)?.dataset.ticket;
      if (key) selection.toggle(key);
    },
    Escape: selection.clear,
  });
  const archive: Editing["archive"] = (tickets) => {
    const run = () => change({ tickets, patch: { archived: true } });
    if (tickets.length === 1) void run();
    else
      removal.ask({
        title: t.plural("tickets.archive.title", tickets.length),
        text: t("tickets.archive.text"),
        action: t("ticket.archive"),
        run,
      });
  };
  return (
    <Editing value={{ selection, change, archive }}>
      {children}
      {selection.tickets.length > 0 && <Selected />}
      {removal.window}
    </Editing>
  );
}

// ---------- the choices ----------

/**
 * One choice for all the tickets: ticked when they share it, sent to those it changes. A text
 * stands for each choice, an empty one for "none".
 */
function OneOf<T extends string>({
  tickets,
  read,
  options,
  write,
}: {
  tickets: readonly Ticket[];
  read: (ticket: Ticket) => T;
  options: readonly MenuOption<T>[];
  write: (value: T) => Pick<RowsChange, "patch" | "preview">;
}) {
  const { change } = useList();
  const first = tickets[0] && read(tickets[0]);
  return (
    <MenuOptions
      value={tickets.every((ticket) => read(ticket) === first) ? first : undefined}
      options={options}
      onValueChange={(value) =>
        change({ tickets: tickets.filter((ticket) => read(ticket) !== value), ...write(value) })
      }
    />
  );
}

/** Ticked when all have the label, a dash when some do: a click gives it to all, or takes it. */
function LabelChoices({
  tickets,
  labels,
}: {
  tickets: readonly Ticket[];
  labels: readonly Label[];
}) {
  const { change } = useList();
  return labels.map(({ name, color }) => {
    const without = tickets.filter((ticket) => !ticket.labels.includes(name));
    const all = without.length === 0;
    return (
      <MenuCheckItem
        key={name}
        checked={all || (without.length < tickets.length && "mixed")}
        onCheckedChange={() =>
          change(
            all
              ? {
                  tickets,
                  patch: { removeLabels: [name] },
                  preview: (ticket) => ({
                    labels: ticket.labels.filter((label) => label !== name),
                  }),
                }
              : {
                  tickets: without,
                  patch: { addLabels: [name] },
                  preview: (ticket) => ({ labels: [...ticket.labels, name] }),
                },
          )
        }
      >
        <Tag color={color}>{name}</Tag>
      </MenuCheckItem>
    );
  });
}

/** The space of a ticket is its identifier without the number. */
const spaceOf = (ticket: Ticket) => ticket.key.slice(0, ticket.key.lastIndexOf("-"));

/** The properties a list can change, each with its icon, its name and its choices. */
function useProperties(tickets: readonly Ticket[]) {
  const t = useT();
  const { data: actors = [] } = useQuery(actorsQuery);
  const { data: labels = [] } = useQuery(labelsQuery);
  const { data: projects = [] } = useQuery(projectsQuery);
  const project = tickets[0]?.project;
  const together = tickets.every((ticket) => ticket.project === project);
  return [
    {
      icon: <CircleDashed aria-hidden />,
      label: t("field.state"),
      choices: (
        <OneOf
          tickets={tickets}
          read={(ticket) => ticket.state}
          options={stateOptions(t)}
          write={(state) => ({ patch: { state }, preview: () => ({ state }) })}
        />
      ),
    },
    {
      icon: <Signal aria-hidden />,
      label: t("field.priority"),
      choices: (
        <OneOf
          tickets={tickets}
          read={(ticket) => ticket.priority}
          options={priorityOptions(t, true)}
          write={(priority) => ({ patch: { priority }, preview: () => ({ priority }) })}
        />
      ),
    },
    {
      icon: <UserRound aria-hidden />,
      label: t("field.assignee"),
      choices: (
        <OneOf
          tickets={tickets}
          read={(ticket) => String(ticket.assignee?.id ?? "")}
          options={[
            { value: "", label: t("field.nobody"), icon: <UserRound aria-hidden /> },
            ...actors.map((actor) => ({
              value: String(actor.id),
              label: actor.name,
              icon: <Who actor={actor} />,
            })),
          ]}
          write={(id) => {
            const assignee = actors.find((actor) => String(actor.id) === id) ?? null;
            return { patch: { assignee: assignee?.id ?? null }, preview: () => ({ assignee }) };
          }}
        />
      ),
    },
    ...(labels.length > 0
      ? [
          {
            icon: <TagIcon aria-hidden />,
            label: t("field.labels"),
            choices: <LabelChoices tickets={tickets} labels={labels} />,
          },
        ]
      : []),
    ...(projects.length > 0
      ? [
          {
            icon: <FolderKanban aria-hidden />,
            label: t("field.project"),
            choices: (
              <OneOf
                tickets={tickets}
                read={(ticket) => ticket.project ?? ""}
                options={projectOptions(
                  t,
                  projects,
                  together ? project : undefined,
                  [...new Set(tickets.map(spaceOf))],
                  true,
                )}
                write={(key) => {
                  const project = key || null;
                  // The server drops the milestone of the project a ticket leaves.
                  return { patch: { project }, preview: () => ({ project, milestone: null }) };
                }}
              />
            ),
          },
        ]
      : []),
  ];
}

// ---------- the menu of a row, or of several ----------

/**
 * The entries of the menu: for one ticket, or for a selection when the row is part of it.
 * Opening in a new tab and copying the link are here because this menu takes the place of the
 * browser's own on a right-click.
 */
export function TicketActions({ tickets }: { tickets: readonly Ticket[] }) {
  const t = useT();
  const { selection, archive } = useList();
  const properties = useProperties(tickets);
  const one = tickets.length === 1 ? tickets[0] : undefined;
  return (
    <>
      {!one && <MenuLabel>{t.plural("tickets.several", tickets.length)}</MenuLabel>}
      {properties.map((property) => (
        <MenuSub key={property.label} icon={property.icon} label={property.label}>
          {property.choices}
        </MenuSub>
      ))}
      <MenuSeparator />
      {one && (
        <>
          <MenuItem
            icon={<ArrowUpRight aria-hidden />}
            link={<a href={ticketPath(one.key)} target="_blank" rel="noopener" />}
          >
            {t("tickets.openTab")}
          </MenuItem>
          <MenuItem
            icon={<Link2 aria-hidden />}
            onSelect={() => void copyLink(t, ticketPath(one.key))}
          >
            {t("ticket.copyLink")}
          </MenuItem>
          <MenuSeparator />
          {!selection.has(one.key) && (
            <MenuItem
              icon={<ListChecks aria-hidden />}
              note="X"
              onSelect={() => selection.toggle(one.key)}
            >
              {t("tickets.pick")}
            </MenuItem>
          )}
        </>
      )}
      <MenuItem icon={<Archive aria-hidden />} onSelect={() => archive(tickets)}>
        {t("ticket.archive")}
      </MenuItem>
    </>
  );
}

// ---------- the bar of a selection ----------

/** What the menu of a row offers, for all the selected tickets; one key on a phone. */
function Selected() {
  const t = useT();
  const { selection, archive } = useList();
  const { tickets } = selection;
  const properties = useProperties(tickets);
  return (
    <SelectionBar aria-label={t("tickets.selection")}>
      <span className="mr-1.5 font-medium whitespace-nowrap" aria-live="polite">
        {t.plural("tickets.selected", tickets.length)}
      </span>
      {properties.map((property) => (
        <Menu key={property.label}>
          <MenuTrigger>
            <Key size="sm" className="phone:hidden">
              {property.icon}
              {property.label}
            </Key>
          </MenuTrigger>
          <MenuContent align="center">{property.choices}</MenuContent>
        </Menu>
      ))}
      <Menu>
        <MenuTrigger>
          <Key size="sm" className="desk:hidden">
            <Pencil aria-hidden />
            {t("action.edit")}
          </Key>
        </MenuTrigger>
        <MenuContent align="center">
          <TicketActions tickets={tickets} />
        </MenuContent>
      </Menu>
      <Key size="sm" className="phone:hidden" onClick={() => archive(tickets)}>
        <Archive aria-hidden />
        {t("ticket.archive")}
      </Key>
      <Key size="sm" iconOnly aria-label={t("tickets.unselect")} onClick={selection.clear}>
        <X aria-hidden />
      </Key>
    </SelectionBar>
  );
}
