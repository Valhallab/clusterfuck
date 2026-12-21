/** Tickets in rows, under their state: the same in the list and on a project. */
import { type InfiniteData, useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import type { TicketState } from "#shared/common.ts";
import type { TicketRow as Ticket, TicketPage } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { labelsQuery, projectsQuery } from "@/lib/query.ts";
import { ticketPath } from "@/shell/nav.ts";
import { GroupHeader, StateGlyph, TicketRow } from "@/ui/index.ts";
import { When, Who } from "./parts.tsx";
import { withColors } from "./ticket-fields.tsx";

export const rowsOf = (data: InfiniteData<TicketPage> | undefined): Ticket[] =>
  data?.pages.flatMap((page) => page.items) ?? [];

function TicketRows({
  tickets,
  withProject,
}: {
  tickets: readonly Ticket[];
  withProject?: boolean;
}) {
  const { data: labels } = useQuery(labelsQuery);
  const { data: projects } = useQuery(projectsQuery);
  return tickets.map((ticket) => (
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
      link={<Link to={ticketPath(ticket.key)} data-ticket="" />}
    />
  ));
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
  return (
    <>
      <GroupHeader level={level} mark={<StateGlyph state={state} decorative />} count={count}>
        {t(`state.${state}`)}
      </GroupHeader>
      <TicketRows {...rows} />
    </>
  );
}
