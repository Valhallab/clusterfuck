/** Tickets in rows, under their state: the same in the list and on a project. */
import { type InfiniteData, useQuery } from "@tanstack/react-query";
import { Ellipsis } from "lucide-react";
import { Link } from "react-router";
import type { TicketState } from "#shared/common.ts";
import type { TicketRow as Ticket, TicketPage } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { labelsQuery, projectsQuery } from "@/lib/query.ts";
import { ticketPath } from "@/shell/nav.ts";
import {
  CheckBox,
  ContextArea,
  GroupHeader,
  Key,
  Menu,
  MenuContent,
  MenuTrigger,
  StateGlyph,
  TicketRow,
} from "@/ui/index.ts";
import { When, Who } from "./parts.tsx";
import { TicketActions, useEditing } from "./ticket-actions.tsx";
import { withColors } from "./ticket-fields.tsx";

export const rowsOf = (data: InfiniteData<TicketPage> | undefined): Ticket[] =>
  data?.pages.flatMap((page) => page.items) ?? [];

/** Characters of the longest identifier: the `idChars` of the `Rows` around these tickets. */
export const idChars = (tickets: readonly Ticket[]) =>
  Math.max(0, ...tickets.map((ticket) => ticket.key.length));

function TicketRows({
  tickets,
  withProject,
}: {
  tickets: readonly Ticket[];
  withProject?: boolean;
}) {
  const t = useT();
  const { data: labels } = useQuery(labelsQuery);
  const { data: projects } = useQuery(projectsQuery);
  const selection = useEditing()?.selection;
  return tickets.map((ticket) => {
    const picked = selection?.has(ticket.key) ?? false;
    const row = (
      <TicketRow
        key={ticket.key}
        id={ticket.key}
        title={ticket.title}
        state={ticket.state}
        priority={ticket.priority}
        labels={withColors(ticket.labels, labels)}
        meta={
          withProject && ticket.project
            ? (projects?.find((project) => project.key === ticket.project)?.name ?? ticket.project)
            : undefined
        }
        who={ticket.assignee ? <Who actor={ticket.assignee} named /> : undefined}
        when={<When at={ticket.updatedAt} as="compact" />}
        link={<Link to={ticketPath(ticket.key)} data-ticket={ticket.key} />}
        before={
          selection && (
            <CheckBox
              aria-label={t("tickets.select", { ticket: ticket.key })}
              checked={picked}
              onCheckedChange={(_on, event) => selection.toggle(ticket.key, event.shiftKey)}
            />
          )
        }
        after={
          selection && (
            <Menu>
              <MenuTrigger>
                <Key size="sm" iconOnly aria-label={t("tickets.actions", { ticket: ticket.key })}>
                  <Ellipsis aria-hidden />
                </Key>
              </MenuTrigger>
              <MenuContent align="end">
                <TicketActions tickets={[ticket]} />
              </MenuContent>
            </Menu>
          )
        }
      />
    );
    if (!selection) return row;
    return (
      // A right-click on a selected row is about the whole selection.
      <ContextArea
        key={ticket.key}
        menu={<TicketActions tickets={picked ? selection.tickets : [ticket]} />}
      >
        {row}
      </ContextArea>
    );
  });
}

export function TicketGroup({
  state,
  count,
  level,
  ...rows
}: {
  state: TicketState;
  tickets: readonly Ticket[];
  count: number | string;
  level?: 2 | 3;
  withProject?: boolean;
}) {
  const t = useT();
  const selection = useEditing()?.selection;
  const keys = rows.tickets.map((ticket) => ticket.key);
  const picked = selection ? keys.filter(selection.has).length : 0;
  return (
    <>
      <GroupHeader
        level={level}
        mark={<StateGlyph state={state} decorative />}
        count={count}
        before={
          selection && (
            <CheckBox
              aria-label={t("tickets.selectGroup", { state: t(`state.${state}`) })}
              checked={picked === keys.length}
              mixed={picked > 0 && picked < keys.length}
              onCheckedChange={(on) => selection.set(keys, on)}
            />
          )
        }
      >
        {t(`state.${state}`)}
      </GroupHeader>
      <TicketRows {...rows} />
    </>
  );
}
