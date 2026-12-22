import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import type { Priority } from "#shared/common.ts";
import type { ProjectDetail, ProjectState } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { projectQuery, queryClient, refreshLists, spacesQuery } from "@/lib/query.ts";
import { keyPath } from "@/shell/nav.ts";
import {
  DAY_LIMITS,
  Dialog,
  MainActionKey,
  SelectMenu,
  TextArea,
  TextField,
  usePageTurn,
} from "@/ui/index.ts";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { PriorityMenu, ProjectStateMenu } from "./ticket-fields.tsx";

type Draft = {
  name: string;
  summary: string;
  content: string;
  state: ProjectState;
  priority: Priority;
  startDate: string;
  targetDate: string;
};
const EMPTY: Draft = {
  name: "",
  summary: "",
  content: "",
  state: "planned",
  priority: "none",
  startDate: "",
  targetDate: "",
};

/** A new project. Its page opens next: that is where its milestones and its tickets are added. */
export default function NewProject({
  space: asked,
  onClose,
}: {
  space?: string;
  onClose: () => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const [draft, setDraft, clear] = useDraft("new project", EMPTY);
  const [chosen, setChosen] = useState(asked);
  const { problems, check, run } = useProblems<"name">();
  const turnPage = usePageTurn();
  const space = (spaces.find((item) => item.key === chosen) ?? spaces[0])?.key;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      size="md"
      fullOnPhone
      title={t("action.newProject")}
      footer={
        <MainActionKey
          {...MAIN}
          onAction={async (key) => {
            check({ name: !draft.name.trim() && "form.name.missing" });
            const { startDate, targetDate, ...texts } = draft;
            const project = await run(() =>
              api.post<ProjectDetail>(apiPath("/projects"), {
                ...texts,
                space,
                ...(startDate ? { startDate } : {}),
                ...(targetDate ? { targetDate } : {}),
              }),
            );
            queryClient.setQueryData(projectQuery(project.key).queryKey, project);
            await turnPage(key, () => {
              clear();
              refreshLists();
              onClose();
              void navigate(keyPath(project.key));
            });
          }}
        >
          {t("project.create")}
        </MainActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.name")}
          autoComplete="off"
          maxLength={MAX.projectName}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
          error={problems.name}
        />
        <TextField
          label={t("project.summary")}
          hint={t("project.summary.hint")}
          autoComplete="off"
          maxLength={MAX.projectSummary}
          value={draft.summary}
          onChange={(event) => set({ summary: event.target.value })}
        />
        <TextArea
          label={t("field.description")}
          hint={t("form.markdown.hint")}
          rows={5}
          maxLength={MAX.markdown}
          value={draft.content}
          onChange={(event) => set({ content: event.target.value })}
        />
        <div className="mb-3 grid grid-cols-2 gap-3">
          <TextField
            label={t("project.start")}
            type="date"
            {...DAY_LIMITS}
            value={draft.startDate}
            onChange={(event) => set({ startDate: event.target.value })}
          />
          <TextField
            label={t("project.target")}
            type="date"
            {...DAY_LIMITS}
            value={draft.targetDate}
            onChange={(event) => set({ targetDate: event.target.value })}
          />
        </div>
        <div className="flex flex-wrap gap-2 coarse:gap-3">
          {spaces.length > 1 && space && (
            <SelectMenu
              aria-label={t("field.space")}
              size="sm"
              value={space}
              onValueChange={setChosen}
              options={spaces.map((item) => ({ value: item.key, label: item.name }))}
            />
          )}
          <ProjectStateMenu value={draft.state} onChange={(state) => set({ state })} />
          <PriorityMenu alone value={draft.priority} onChange={(priority) => set({ priority })} />
        </div>
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}
