/** Changes made on screen: shown at once, taken back with a message when the server refuses. */
import { type InfiniteData, useMutation } from "@tanstack/react-query";
import type { OwnerRequest } from "#shared/requests.ts";
import type { TicketDetail, TicketPage, TicketRow, UpdateTicketInput } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { ticketPath } from "@/shell/nav.ts";
import { api, apiPath } from "./api.ts";
import { Canceled, errorText } from "./errors.ts";
import { notify } from "./notices.ts";
import { queryClient, refreshLists, refreshTicket, ticketQuery } from "./query.ts";

/** Shows a refused action as a notice. */
export function useReport(): (error: unknown) => void {
  const t = useT();
  return (error) => {
    if (!(error instanceof Canceled)) notify({ tone: "problem", text: errorText(t, error) });
  };
}

export type TicketChange = {
  patch: UpdateTicketInput;
  /** What the ticket looks like once changed, until the server's answer. */
  preview?: Partial<TicketDetail>;
};

/** Changes a ticket. Its changes are sent one after the other, in the order they were made. */
export function useTicketChange(key: string) {
  const report = useReport();
  const { queryKey } = ticketQuery(key);
  return useMutation({
    mutationKey: ["ticket", key],
    scope: { id: `ticket ${key}` },
    mutationFn: ({ patch }: TicketChange) =>
      api.patch<TicketDetail>(apiPath(`/tickets/${key}`), patch),
    onMutate: async ({ preview }) => {
      await queryClient.cancelQueries({ queryKey });
      const before = queryClient.getQueryData(queryKey);
      if (!before || !preview) return undefined;
      queryClient.setQueryData(queryKey, { ...before, ...preview });
      // Only the fields this change touched: another change may have been made meanwhile.
      return Object.fromEntries(
        Object.keys(preview).map((field) => [field, before[field as keyof TicketDetail]]),
      ) as Partial<TicketDetail>;
    },
    onError: (error, _change, undo) => {
      if (undo)
        queryClient.setQueryData(queryKey, (now) => (now ? { ...now, ...undo } : undefined));
      report(error);
    },
    onSuccess: (ticket) => {
      // Another change is waiting: its preview must not be overwritten by this answer.
      if (queryClient.isMutating({ mutationKey: ["ticket", key] }) <= 1)
        queryClient.setQueryData(queryKey, ticket);
    },
    onSettled: (_ticket, error) => {
      // Once, after the last of the changes made in a row.
      if (queryClient.isMutating({ mutationKey: ["ticket", key] }) > 1) return;
      refreshLists();
      // An accepted change came back with the whole ticket; after a refusal, read it.
      if (error) return queryClient.invalidateQueries({ queryKey });
    },
  });
}

export type RowsChange = {
  tickets: readonly TicketRow[];
  patch: UpdateTicketInput;
  /** What a row looks like once changed, until the lists are read again. */
  preview?: (ticket: TicketRow) => Partial<TicketRow>;
};

/** Requests sent together for a change of several tickets. */
const TOGETHER = 4;

/**
 * Changes tickets from a list, one or many: the rows show it at once, each ticket is sent, and
 * one message says what the server refused. Changes follow each other in the order they were
 * made, and the lists are read again once, after the last one.
 */
export function useRowsChange(): (change: RowsChange) => Promise<void> {
  const t = useT();
  const { mutateAsync } = useMutation({
    mutationKey: ["rows"],
    scope: { id: "rows" },
    onMutate: async ({ tickets, preview }: RowsChange) => {
      if (!preview) return;
      const keys = new Set(tickets.map((ticket) => ticket.key));
      await queryClient.cancelQueries({ queryKey: ["tickets"] });
      queryClient.setQueriesData<InfiniteData<TicketPage>>({ queryKey: ["tickets"] }, (data) =>
        data?.pages
          ? {
              ...data,
              pages: data.pages.map((page) => ({
                ...page,
                items: page.items.map((item) =>
                  keys.has(item.key) ? { ...item, ...preview(item) } : item,
                ),
              })),
            }
          : data,
      );
    },
    // A refusal is said here, not thrown: nobody waits for the answer of a menu.
    mutationFn: async ({ tickets, patch }) => {
      const refused: { key: string; error: unknown }[] = [];
      const left = [...tickets];
      const one = async () => {
        for (let ticket = left.shift(); ticket; ticket = left.shift()) {
          const { key } = ticket;
          try {
            queryClient.setQueryData(
              ticketQuery(key).queryKey,
              await api.patch<TicketDetail>(apiPath(`/tickets/${key}`), patch),
            );
          } catch (error) {
            refused.push({ key, error });
          }
        }
      };
      await Promise.all(Array.from({ length: TOGETHER }, one));
      const done = tickets.length - refused.length;
      if (refused.length > 0)
        notify({
          tone: "problem",
          text: t.plural("tickets.refused", refused.length, {
            tickets: refused.map((item) => item.key).join(", "),
            reason: errorText(t, refused[0]?.error),
          }),
        });
      if (patch.archived && done > 0)
        notify({
          tone: "done",
          text: t.plural("tickets.archived", done),
          link:
            tickets.length === 1 && tickets[0]
              ? { to: ticketPath(tickets[0].key), label: t("action.open") }
              : undefined,
        });
      else if (done > 1) notify({ tone: "done", text: t.plural("tickets.changed", done) });
    },
    onSettled: () => {
      if (queryClient.isMutating({ mutationKey: ["rows"] }) <= 1) refreshLists();
    },
  });
  return async (change) => {
    // None when every ticket already is what was chosen.
    if (change.tickets.length > 0) await mutateAsync(change);
  };
}

export type Answer = { choice?: string; text?: string };

/** Sends the owner's answer to a request; the lists follow once the server has it. */
export async function sendAnswer(request: OwnerRequest, answer: Answer): Promise<void> {
  await api.post(apiPath(`/requests/${request.id}/answer`), answer);
  // Leaves "For you" at once, before the lists are read again.
  queryClient.setQueryData(["requests", "open"], (items: OwnerRequest[] | undefined) =>
    items?.filter((item) => item.id !== request.id),
  );
  void refreshTicket(request.ticket);
}
