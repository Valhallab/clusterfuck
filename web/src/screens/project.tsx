import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  Ellipsis,
  Link as LinkIcon,
  Pencil,
  Plus,
} from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router";
import type { Comment } from "#shared/comments.ts";
import type { ProjectDetail } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { apiPath } from "@/lib/api.ts";
import { type ProjectChange, useProjectChange } from "@/lib/changes.ts";
import { copyLink } from "@/lib/clipboard.ts";
import { LIST_STATES, MAX } from "@/lib/constants.ts";
import { useDraft } from "@/lib/drafts.ts";
import { Canceled } from "@/lib/errors.ts";
import {
  projectQuery,
  projectTicketsQuery,
  queryClient,
  refreshLists,
  spacesQuery,
} from "@/lib/query.ts";
import { keyPath, PATHS } from "@/shell/nav.ts";
import {
  Activity,
  Crumbs,
  DateInput,
  DocTitle,
  DotBar,
  Empty,
  Grid,
  Key,
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuSeparator,
  MenuTrigger,
  Panel,
  PanelHeader,
  Percent,
  Prop,
  PropList,
  Prose,
  Rows,
  StateGlyph,
  TextField,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { CommentBox, CommentEntry, withComment } from "./comments.tsx";
import { Folded } from "./folded.tsx";
import { Milestones } from "./milestones.tsx";
import {
  Markdown,
  Mono,
  MoreKey,
  PROJECT_MARK,
  percent,
  rich,
  Unread,
  useTitle,
  When,
} from "./parts.tsx";
import { saveTexts, TextEditor } from "./text-editor.tsx";
import { PriorityMenu, ProjectStateMenu } from "./ticket-fields.tsx";
import { idChars, rowsOf, TicketGroup } from "./ticket-rows.tsx";

function Tickets({ project }: { project: ProjectDetail }) {
  const t = useT();
  const frame = useFrame();
  const query = useInfiniteQuery(projectTicketsQuery(project.key));
  const tickets = rowsOf(query.data);
  return (
    <Panel>
      <PanelHeader title={t("nav.tickets")}>
        <Key size="sm" onClick={() => frame.create({ project: project.key, space: project.space })}>
          <Plus aria-hidden />
          {t("action.newTicket")}
        </Key>
      </PanelHeader>
      {tickets.length === 0 ? (
        <Empty title={t("project.noTickets")} />
      ) : (
        <Rows idChars={idChars(tickets)}>
          {LIST_STATES.map((state) => {
            const some = tickets.filter((ticket) => ticket.state === state);
            return (
              some.length > 0 && (
                <TicketGroup key={state} state={state} tickets={some} count={some.length} />
              )
            );
          })}
          <MoreKey query={query} label={t("tickets.showMore")} className="px-2 py-2" />
        </Rows>
      )}
    </Panel>
  );
}

/** Phones: where the project stands, before its text. The panel on the side says it elsewhere. */
function Standing({ project }: { project: ProjectDetail }) {
  const t = useT();
  return (
    <div className="-mt-1 mb-3.5 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 desk:hidden">
      <span className="inline-flex items-center gap-1.75 font-medium">
        <StateGlyph state={PROJECT_MARK[project.state]} decorative />
        {t(`project.state.${project.state}`)}
      </span>
      <span className="ml-auto text-ink-3">
        {t("project.closed")}{" "}
        <Mono>
          {project.progress.done}/{project.progress.total}
        </Mono>
      </span>
      <span className="flex basis-full items-center gap-2.5">
        <DotBar
          value={percent(project)}
          label={t("project.progress", { name: project.name })}
          fill
        />
        <Percent value={percent(project)} />
      </span>
    </div>
  );
}

/** The name, the summary and the description, being written. */
function Texts({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const t = useT();
  // What the person started from, even when the project is read again meanwhile.
  const [opened] = useState(project);
  const [name, setName, clearName] = useDraft(`name ${opened.key}`, opened.name);
  const [summary, setSummary, clearSummary] = useDraft(`summary ${opened.key}`, opened.summary);
  const [missing, setMissing] = useState(false);
  return (
    <TextEditor
      draft={`content ${opened.key}`}
      label={t("field.description")}
      value={opened.content}
      onClose={() => {
        clearName();
        clearSummary();
        onClose();
      }}
      onSave={async (content, overwrite) => {
        setMissing(!name.trim());
        if (!name.trim()) throw new Canceled();
        const saved = await saveTexts(
          apiPath(`/projects/${opened.key}`),
          opened,
          { name: name.trim(), summary: summary.trim(), content },
          overwrite,
        );
        queryClient.setQueryData(projectQuery(opened.key).queryKey, saved);
        refreshLists();
      }}
    >
      <h1 className="sr-only">{project.name}</h1>
      <TextField
        label={t("field.name")}
        autoFocus
        maxLength={MAX.projectName}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={missing ? t("form.name.missing") : undefined}
      />
      <TextField
        label={t("project.summary")}
        hint={t("project.summary.hint")}
        maxLength={MAX.projectSummary}
        value={summary}
        onChange={(event) => setSummary(event.target.value)}
      />
    </TextEditor>
  );
}

function Properties({
  project,
  change,
}: {
  project: ProjectDetail;
  change: (change: ProjectChange) => void;
}) {
  const t = useT();
  const { data: spaces = [] } = useQuery(spacesQuery);
  const others = project.spaces.filter((space) => space !== project.space);
  const setSpaces = (otherSpaces: string[]) =>
    change({ patch: { otherSpaces }, preview: { spaces: [project.space, ...otherSpaces] } });
  return (
    <PropList>
      <Prop label={t("field.state")}>
        <ProjectStateMenu
          value={project.state}
          onChange={(state) => change({ patch: { state }, preview: { state } })}
        />
      </Prop>
      <Prop label={t("project.closed")} mono>
        {project.progress.done}/{project.progress.total}
      </Prop>
      <Prop label={t("field.priority")}>
        <PriorityMenu
          value={project.priority}
          onChange={(priority) => change({ patch: { priority }, preview: { priority } })}
        />
      </Prop>
      <Prop label={t("nav.spaces")}>
        <Menu>
          <MenuTrigger>
            <Key size="sm" className="max-w-full min-w-0">
              <span className="sr-only">{t("label.before", { label: t("nav.spaces") })}</span>
              <span className="truncate font-mono text-mono">{project.spaces.join(", ")}</span>
              <ChevronDown aria-hidden className="text-ink-3" />
            </Key>
          </MenuTrigger>
          <MenuContent>
            {spaces.map((space) => (
              <MenuCheckItem
                key={space.key}
                checked={project.spaces.includes(space.key)}
                // Its number was given in that space: it stays there.
                disabled={space.key === project.space}
                onCheckedChange={(on) =>
                  setSpaces(on ? [...others, space.key] : others.filter((key) => key !== space.key))
                }
              >
                {space.name}
              </MenuCheckItem>
            ))}
          </MenuContent>
        </Menu>
      </Prop>
      <Prop label={t("project.start")}>
        <DateInput
          aria-label={t("project.start")}
          value={project.startDate}
          onValueChange={(startDate) => change({ patch: { startDate }, preview: { startDate } })}
        />
      </Prop>
      <Prop label={t("project.target")}>
        <DateInput
          aria-label={t("project.target")}
          value={project.targetDate}
          onValueChange={(targetDate) => change({ patch: { targetDate }, preview: { targetDate } })}
        />
      </Prop>
      {project.startedAt && !project.startDate && (
        <Prop label={t("project.started")} mono>
          <When at={project.startedAt} as="day" />
        </Prop>
      )}
      {project.completedAt && (
        <Prop label={t("project.completed")} mono>
          <When at={project.completedAt} as="day" />
        </Prop>
      )}
      <Prop label={t("field.updated")} mono>
        <When at={project.updatedAt} as="day" />
      </Prop>
    </PropList>
  );
}

function Sheet({ project }: { project: ProjectDetail }) {
  const t = useT();
  const put = (comment: Comment) =>
    queryClient.setQueryData(
      projectQuery(project.key).queryKey,
      (current) => current && { ...current, comments: withComment(current.comments, comment) },
    );
  const { mutate: change } = useProjectChange(project.key);
  const [editing, setEditing] = useState(false);
  const archived = project.archivedAt !== null;
  return (
    <>
      <Crumbs
        items={[
          <Link
            key="projects"
            to={PATHS.projects}
            className="hit text-inherit no-underline hover:underline"
          >
            {t("nav.projects")}
          </Link>,
          <Mono key="project">{project.key}</Mono>,
        ]}
      />
      {/* Wide: the tickets follow the text, whatever the height of the side column. */}
      <Grid
        layout="ticket"
        className="desk:max-xl:[&>aside~*]:col-span-2 xl:grid-rows-[auto_auto_1fr] xl:[&>aside]:col-start-2 xl:[&>aside]:row-span-3 xl:[&>aside]:row-start-1"
      >
        <Panel>
          {editing ? (
            <Texts project={project} onClose={() => setEditing(false)} />
          ) : (
            <>
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <DocTitle>{project.name}</DocTitle>
                </div>
                <Key size="sm" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden />
                  <span className="phone:sr-only">{t("action.edit")}</span>
                </Key>
                <Menu>
                  <MenuTrigger>
                    <Key size="sm" iconOnly aria-label={t("ticket.actions")}>
                      <Ellipsis aria-hidden />
                    </Key>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuItem
                      icon={<LinkIcon aria-hidden />}
                      onSelect={() => void copyLink(t, keyPath(project.key))}
                    >
                      {t("ticket.copyLink")}
                    </MenuItem>
                    <MenuSeparator />
                    <MenuItem
                      icon={archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                      onSelect={() =>
                        change({
                          patch: { archived: !archived },
                          preview: { archivedAt: archived ? null : new Date().toISOString() },
                        })
                      }
                    >
                      {t(archived ? "ticket.unarchive" : "ticket.archive")}
                    </MenuItem>
                  </MenuContent>
                </Menu>
              </div>
              {archived && (
                <p className="mb-3 text-ink-3">
                  {rich(t("ticket.archived"), { date: <When at={project.archivedAt ?? ""} /> })}
                </p>
              )}
              <Standing project={project} />
              {project.summary || project.content.trim() ? (
                <Folded>
                  {project.summary && (
                    <Prose className="mb-3">
                      <p>{project.summary}</p>
                    </Prose>
                  )}
                  {project.content.trim() && <Markdown text={project.content} />}
                </Folded>
              ) : (
                <p className="text-ink-3">{t("ticket.noDescription")}</p>
              )}
            </>
          )}
        </Panel>
        <aside aria-label={t("ticket.properties")}>
          <Panel>
            <div className="mb-3 flex items-center gap-2.5 phone:hidden">
              <DotBar
                value={percent(project)}
                label={t("project.progress", { name: project.name })}
                fill
              />
              <Percent value={percent(project)} />
            </div>
            <Properties project={project} change={change} />
          </Panel>
          <Milestones project={project} />
        </aside>
        <Tickets project={project} />
        <Panel>
          <PanelHeader title={t("project.comments")} />
          {project.comments.length > 0 && (
            <Activity className="mb-4">
              {project.comments.map((comment) => (
                <CommentEntry key={comment.id} comment={comment} onChanged={put} />
              ))}
            </Activity>
          )}
          <CommentBox path={`/projects/${project.key}`} onAdded={put} />
        </Panel>
      </Grid>
    </>
  );
}

/** A project: what it is for, where it stands, its milestones and its tickets. */
export default function Project() {
  const { key = "" } = useParams();
  const id = key.toUpperCase();
  const project = useQuery(projectQuery(id));
  const tickets = useInfiniteQuery(projectTicketsQuery(id));
  useTitle(project.data?.name ?? id);
  if (!project.data || tickets.isPending)
    return <Unread query={project} className="mt-10.5 min-h-120" />;
  return <Sheet key={id} project={project.data} />;
}
