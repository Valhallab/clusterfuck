/** The milestones of a project: where each stands, adding, changing and deleting them. */
import { Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type { Milestone, ProjectDetail } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { api, apiPath } from "@/lib/api.ts";
import { MAX } from "@/lib/constants.ts";
import { projectQuery, queryClient, refreshLists } from "@/lib/query.ts";
import { fullDay } from "@/lib/time.ts";
import {
  ActionKey,
  DAY_LIMITS,
  Dialog,
  DotBar,
  Key,
  Menu,
  MenuContent,
  MenuItem,
  MenuTrigger,
  Panel,
  PanelHeader,
  TextArea,
  TextField,
} from "@/ui/index.ts";
import { useRemoval } from "./confirm-removal.tsx";
import { Form, FormProblem, MAIN, useProblems } from "./form.tsx";
import { Markdown, Mono, percent } from "./parts.tsx";

/** The server answers with the whole project: shown at once, the rest is read again. */
function put(project: ProjectDetail): void {
  queryClient.setQueryData(projectQuery(project.key).queryKey, project);
  refreshLists();
  void queryClient.invalidateQueries({ queryKey: ["ticket"] });
}

function MilestoneWindow({
  project,
  milestone,
  onClose,
}: {
  project: string;
  /** The one to change; a new one otherwise. */
  milestone?: Milestone;
  onClose: () => void;
}) {
  const t = useT();
  const [name, setName] = useState(milestone?.name ?? "");
  const [description, setDescription] = useState(milestone?.description ?? "");
  const [targetDate, setTargetDate] = useState(milestone?.targetDate ?? "");
  const { problems, check, run } = useProblems<"name">({ conflict: "name" });
  return (
    <Dialog
      open
      onOpenChange={onClose}
      title={t(milestone ? "milestone.edit" : "milestone.new")}
      footer={
        <ActionKey
          {...MAIN}
          onAction={async () => {
            check({ name: !name.trim() && "form.name.missing" });
            const texts = { name, description };
            put(
              await run(() =>
                milestone
                  ? api.patch<ProjectDetail>(apiPath(`/milestones/${milestone.id}`), {
                      ...texts,
                      targetDate: targetDate || null,
                    })
                  : api.post<ProjectDetail>(apiPath(`/projects/${project}/milestones`), {
                      ...texts,
                      ...(targetDate ? { targetDate } : {}),
                    }),
              ),
            );
            onClose();
          }}
        >
          {t(milestone ? "action.save" : "milestone.create")}
        </ActionKey>
      }
    >
      <Form>
        <TextField
          label={t("field.name")}
          autoComplete="off"
          maxLength={MAX.milestoneName}
          value={name}
          onChange={(event) => setName(event.target.value)}
          error={problems.name}
        />
        <TextArea
          label={t("field.description")}
          hint={t("form.markdown.hint")}
          rows={3}
          maxLength={MAX.milestoneDescription}
          value={description}
          onChange={(event) => setDescription(event.target.value)}
        />
        <TextField
          label={t("project.target")}
          type="date"
          {...DAY_LIMITS}
          value={targetDate}
          onChange={(event) => setTargetDate(event.target.value)}
        />
        <FormProblem>{problems.form}</FormProblem>
      </Form>
    </Dialog>
  );
}

export function Milestones({ project }: { project: ProjectDetail }) {
  const t = useT();
  const [open, setOpen] = useState<Milestone | "new" | null>(null);
  const removal = useRemoval();
  return (
    <Panel className="mt-4">
      <PanelHeader title={t("project.milestones")} className="mb-1">
        <Key size="sm" onClick={() => setOpen("new")}>
          <Plus aria-hidden />
          {t("action.add")}
        </Key>
      </PanelHeader>
      {project.milestones.length === 0 && (
        <p className="py-1.5 text-ink-3">{t("milestone.none")}</p>
      )}
      <ul className="grid">
        {project.milestones.map((milestone) => (
          <li key={milestone.id} className="border-b border-line py-2.5 last:border-0">
            <div className="flex items-center gap-2.5">
              <span className="min-w-0 flex-1 font-medium">{milestone.name}</span>
              <Mono className="text-ink-3">
                {milestone.progress.done}/{milestone.progress.total}
              </Mono>
              <Menu>
                <MenuTrigger>
                  <Key
                    size="sm"
                    iconOnly
                    aria-label={t("milestone.actions", { name: milestone.name })}
                  >
                    <Ellipsis aria-hidden />
                  </Key>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuItem icon={<Pencil aria-hidden />} onSelect={() => setOpen(milestone)}>
                    {t("action.edit")}
                  </MenuItem>
                  <MenuItem
                    icon={<Trash2 aria-hidden />}
                    onSelect={() =>
                      removal.ask({
                        title: t("action.delete.title", { name: milestone.name }),
                        text: t("milestone.delete.text"),
                        action: t("action.delete"),
                        run: async () =>
                          put(
                            await api.delete<ProjectDetail>(apiPath(`/milestones/${milestone.id}`)),
                          ),
                      })
                    }
                  >
                    {t("action.delete")}
                  </MenuItem>
                </MenuContent>
              </Menu>
            </div>
            <div className="mt-1.5 flex">
              <DotBar
                value={percent(milestone)}
                label={t("project.progress", { name: milestone.name })}
                fill
              />
            </div>
            {milestone.targetDate && (
              <p className="mt-1.5 text-xs text-ink-3">
                {fullDay(t.language, milestone.targetDate)}
              </p>
            )}
            {milestone.description.trim() && (
              <Markdown text={milestone.description} className="mt-1.5 text-xs text-ink-3" />
            )}
          </li>
        ))}
      </ul>
      {open && (
        <MilestoneWindow
          project={project.key}
          milestone={open === "new" ? undefined : open}
          onClose={() => setOpen(null)}
        />
      )}
      {removal.window}
    </Panel>
  );
}
