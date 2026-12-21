/** Changes made on screen: shown at once, taken back with a message when the server refuses. */
import { useMutation } from "@tanstack/react-query";
import type { OwnerRequest } from "#shared/requests.ts";
import type { TicketDetail, UpdateTicketInput } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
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
