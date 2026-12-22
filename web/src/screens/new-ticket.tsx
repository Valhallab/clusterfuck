import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Priority, TicketState } from "#shared/common.ts";
import type { TicketDetail } from "#shared/tickets.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { notify } from "@/lib/notices.ts";
import { labelsQuery, projectsQuery, refreshLists, spacesQuery } from "@/lib/query.ts";
import { PATHS, ticketPath } from "@/shell/nav.ts";
import {
  Dialog,
  Key,
  MainActionKey,
  SelectMenu,
  TextArea,
  TextField,
  usePageTurn,
} from "@/ui/index.ts";
import type { NewTicketDefaults } from "./actions.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { LabelMenu, PriorityMenu, ProjectMenu, StateMenu } from "./ticket-fields.tsx";

type Draft = {
  title: string;
  description: string;
  state: TicketState;
  priority: Priority;
  labels: readonly string[];
};
const EMPTY: Draft = {
  title: "",
  description: "",
  state: "backlog",
  priority: "none",
  labels: [],
};
/** The space of the last ticket created here, offered for the next one. */
let lastSpace: string | undefined;

export default function NewTicket({
  defaults,
  onClose,
}: {
  defaults: NewTicketDefaults;
  onClose: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const { data: projects = [] } = useQuery(projectsQuery);
  const { data: labels = [] } = useQuery(labelsQuery);
  const [draft, setDraft, clear] = useDraft("new ticket", EMPTY);
  const [chosen, setChosen] = useState(defaults.space ?? lastSpace);
  const [project, setProject] = useState<string | null>(defaults.project ?? null);
  const { problems, check, run } = useProblems<"title">();
  const turnPage = usePageTurn();

  const within = projects.find((item) => item.key === project);
  // The project decides when no space was chosen, or when it does not cover the chosen one.
  const space =
    within && (!chosen || !within.spaces.includes(chosen))
      ? within.space
      : (spaces.find((item) => item.key === chosen) ?? spaces[0])?.key;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });

  if (spaces.length === 0)
    return (
      <Dialog
        open
        onOpenChange={onClose}
        title={t("action.newTicket")}
        description={t("space.first.text")}
        footer={
          <Key
            variant="primary"
            onClick={() => {
              onClose();
              void navigate(PATHS.tickets);
            }}
          >
            {t("space.first.title")}
          </Key>
        }
      />
    );
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="md"
      fullOnPhone
      title={t(defaults.parent ? "ticket.newChild" : "action.newTicket")}
      description={
        defaults.parent ? t("ticket.newChild.of", { ticket: defaults.parent }) : undefined
      }
      footer={
        <MainActionKey
          {...MAIN}
          onAction={async (key) => {
            check({ title: !draft.title.trim() && "form.title.missing" });
            const ticket = await run(() =>
              api.post<TicketDetail>(apiPath("/tickets"), {
                ...draft,
                space,
                ...(project ? { project } : {}),
                ...(defaults.parent ? { parent: defaults.parent } : {}),
              }),
            );
            lastSpace = ticket.space;
            await turnPage(key, () => {
              clear();
              refreshLists();
              notify({
                tone: "done",
                text: t("ticket.created", { ticket: ticket.key }),
                link: { to: ticketPath(ticket.key), label: t("action.open") },
              });
              onClose();
            });
          }}
        >
          {t("ticket.create")}
        </MainActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.title")}
          name="title"
          autoComplete="off"
          maxLength={MAX.title}
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
          error={problems.title}
        />
        <TextArea
          label={t("field.description")}
          hint={t("form.markdown.hint")}
          rows={7}
          maxLength={MAX.markdown}
          value={draft.description}
          onChange={(event) => set({ description: event.target.value })}
        />
        <div className="flex flex-wrap gap-2 coarse:gap-3">
          {spaces.length > 1 && space && !defaults.parent && (
            <SelectMenu
              aria-label={t("field.space")}
              size="sm"
              value={space}
              onValueChange={(key) => {
                setChosen(key);
                if (within && !within.spaces.includes(key)) setProject(null);
              }}
              options={spaces.map((item) => ({ value: item.key, label: item.name }))}
            />
          )}
          <StateMenu value={draft.state} onChange={(state) => set({ state })} />
          <PriorityMenu alone value={draft.priority} onChange={(priority) => set({ priority })} />
          {projects.length > 0 && space && (
            <ProjectMenu
              alone
              value={project}
              onChange={setProject}
              projects={projects}
              space={space}
            />
          )}
          {labels.length > 0 && (
            <LabelMenu
              alone
              value={draft.labels}
              onChange={(names) => set({ labels: names })}
              labels={labels}
            />
          )}
        </div>
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}
