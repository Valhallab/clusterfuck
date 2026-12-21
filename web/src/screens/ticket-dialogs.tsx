/** The windows of a ticket: its links to other tickets, a link to a page. */
import { useQuery } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import type { TicketDetail } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { LINK_KINDS, MAX, TICKET_KEY } from "@/lib/constants.ts";
import { errorText } from "@/lib/errors.ts";
import { refreshTicket, searchQuery } from "@/lib/query.ts";
import { useSettled } from "@/lib/settled.ts";
import { completeAddress } from "@/lib/url.ts";
import {
  ActionKey,
  Dialog,
  Key,
  Row,
  Rows,
  RowTitle,
  SelectMenu,
  StateGlyph,
  TextField,
} from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { Mono } from "./parts.tsx";

type WindowProps = { ticket: TicketDetail; onClose: () => void };

export function LinksWindow({ ticket, onClose }: WindowProps) {
  const t = useT();
  const [kind, setKind] = useState<(typeof LINK_KINDS)[number]>("related");
  const [target, setTarget] = useState("");
  const q = useSettled(target.trim(), 200);
  const { data = [] } = useQuery(searchQuery(q));
  const { problems, show, check, run } = useProblems<"target">({
    not_found: "target",
    conflict: "target",
    invalid: "target",
  });
  const typed = target.trim().toUpperCase();
  const offered = q
    ? data
        .filter(
          (hit) =>
            hit.key !== ticket.key &&
            hit.key !== typed &&
            !ticket.links.some((link) => link.ticket.key === hit.key),
        )
        .slice(0, 5)
    : [];
  return (
    <Dialog open onOpenChange={onClose} size="md" fullOnPhone title={t("link.title")}>
      <Form>
        <div className="mb-3">
          <SelectMenu
            aria-label={t("link.kind")}
            value={kind}
            onValueChange={setKind}
            options={LINK_KINDS.map((value) => ({ value, label: t(`link.${value}`) }))}
          />
        </div>
        <TextField
          label={t("field.ticket")}
          hint={t("link.target.hint")}
          autoComplete="off"
          maxLength={MAX.search}
          value={target}
          onChange={(event) => setTarget(event.target.value)}
          error={problems.target}
        />
        {offered.length > 0 && (
          <Rows className="mb-3">
            {offered.map((hit) => (
              <button
                key={hit.key}
                type="button"
                onClick={() => setTarget(hit.key)}
                className="row row-link hit flex min-h-10 items-center gap-2.5 px-2 py-1.5 text-left"
              >
                <StateGlyph state={hit.state} />
                <Mono className="flex-none text-ink-3">{hit.key}</Mono>
                <RowTitle>{hit.title}</RowTitle>
              </button>
            ))}
          </Rows>
        )}
        <FormProblem>{problems.form}</FormProblem>
        <div className="flex justify-end">
          <ActionKey
            {...MAIN}
            onAction={async () => {
              check({
                target: !TICKET_KEY.test(typed) && "link.target.wrong",
              });
              await run(() =>
                api.post(apiPath(`/tickets/${ticket.key}/links`), { kind, target: typed }),
              );
              setTarget("");
              await refreshTicket(ticket.key);
            }}
          >
            {t("link.add")}
          </ActionKey>
        </div>
      </Form>
      {ticket.links.length > 0 && (
        <Rows className="mt-4">
          {ticket.links.map((link) => (
            <Row key={link.id} phone="inline">
              <StateGlyph state={link.ticket.state} />
              <span className="min-w-0 flex-1">
                <span className="block text-xs text-ink-3">
                  {t(`link.${link.kind}`)} <Mono>{link.ticket.key}</Mono>
                </span>
                <span className="block truncate font-medium">{link.ticket.title}</span>
              </span>
              <Key
                size="sm"
                iconOnly
                aria-label={t("link.remove", { ticket: link.ticket.key })}
                onClick={() =>
                  void api
                    .delete(apiPath(`/tickets/${ticket.key}/links/${link.id}`))
                    .then(() => refreshTicket(ticket.key))
                    .catch((error) => show({ form: errorText(t, error) }))
                }
              >
                <Trash2 aria-hidden />
              </Key>
            </Row>
          ))}
        </Rows>
      )}
    </Dialog>
  );
}

export function AttachmentWindow({ ticket, onClose }: WindowProps) {
  const t = useT();
  const [address, setAddress] = useState("");
  const [title, setTitle] = useState("");
  const { problems, check, run } = useProblems<"url">({ invalid: "url", conflict: "url" });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t("attachment.add")}
      description={t("attachment.text")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            const typed = completeAddress(address);
            check({ url: "problem" in typed && (`form.url.${typed.problem}` as const) });
            if ("problem" in typed) return;
            // Without a title, the address says it: "nova.example/report".
            const { host, pathname } = new URL(typed.url);
            const name = title.trim() || `${host}${pathname === "/" ? "" : pathname}`;
            await run(() =>
              api.post(apiPath(`/tickets/${ticket.key}/attachments`), {
                url: typed.url,
                title: name.slice(0, MAX.attachmentTitle),
              }),
            );
            await refreshTicket(ticket.key);
            onClose();
          }}
        >
          {t("action.add")}
        </ActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.url")}
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="nova.example/report"
          maxLength={MAX.url}
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          error={problems.url}
        />
        <TextField
          label={t("field.title")}
          hint={t("attachment.title.hint")}
          autoComplete="off"
          maxLength={MAX.attachmentTitle}
          value={title}
          onChange={(event) => setTitle(event.target.value)}
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}
