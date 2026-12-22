import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Link, useParams } from "react-router";
import type { Comment } from "#shared/comments.ts";
import type { Milestone, ProjectDetail } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { LIST_STATES } from "@/lib/constants.ts";
import { projectQuery, projectTicketsQuery, queryClient } from "@/lib/query.ts";
import { fullDay } from "@/lib/time.ts";
import { PATHS } from "@/shell/nav.ts";
import {
  Activity,
  Crumbs,
  DocTitle,
  DotBar,
  Empty,
  Grid,
  Key,
  Panel,
  PanelHeader,
  Percent,
  PriorityGlyph,
  Prop,
  PropList,
  Prose,
  Rows,
  StateGlyph,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { CommentBox, CommentEntry, withComment } from "./comments.tsx";
import { Folded } from "./folded.tsx";
import { Markdown, Mono, MoreKey, PROJECT_MARK, percent, Unread, useTitle } from "./parts.tsx";
import { idChars, rowsOf, TicketGroup } from "./ticket-rows.tsx";

function Milestones({ milestones }: { milestones: readonly Milestone[] }) {
  const t = useT();
  return (
    <ul className="grid">
      {milestones.map((milestone) => (
        <li key={milestone.id} className="border-b border-line py-2.5 last:border-0">
          <div className="flex items-baseline gap-2.5">
            <span className="min-w-0 flex-1 font-medium">{milestone.name}</span>
            <Mono className="text-ink-3">
              {milestone.progress.done}/{milestone.progress.total}
            </Mono>
          </div>
          <div className="mt-1.5 flex">
            <DotBar
              value={percent(milestone)}
              label={t("project.progress", { name: milestone.name })}
              fill
            />
          </div>
          {milestone.targetDate && (
            <p className="mt-1.5 text-xs text-ink-3">{fullDay(t.language, milestone.targetDate)}</p>
          )}
          {milestone.description.trim() && (
            <Markdown text={milestone.description} className="mt-1.5 text-xs text-ink-3" />
          )}
        </li>
      ))}
    </ul>
  );
}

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

function Sheet({ project }: { project: ProjectDetail }) {
  const t = useT();
  const put = (comment: Comment) =>
    queryClient.setQueryData(
      projectQuery(project.key).queryKey,
      (current) => current && { ...current, comments: withComment(current.comments, comment) },
    );
  const day = (value: string | null) => value && fullDay(t.language, value);
  const dates = [
    [t("project.start"), day(project.startDate ?? project.startedAt)],
    [t("project.target"), day(project.targetDate)],
    [t("project.completed"), day(project.completedAt)],
    [t("field.updated"), day(project.updatedAt)],
  ] as const;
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
          <DocTitle>{project.name}</DocTitle>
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
            <PropList>
              <Prop label={t("field.state")}>
                <StateGlyph state={PROJECT_MARK[project.state]} decorative />
                {t(`project.state.${project.state}`)}
              </Prop>
              <Prop label={t("project.closed")} mono>
                {project.progress.done}/{project.progress.total}
              </Prop>
              <Prop label={t("field.priority")}>
                <PriorityGlyph priority={project.priority} decorative />
                {t(`priority.${project.priority}`)}
              </Prop>
              <Prop label={t("nav.spaces")} mono>
                {project.spaces.join(", ")}
              </Prop>
              {dates.map(
                ([label, value]) =>
                  value && (
                    <Prop key={label} label={label} mono>
                      {value}
                    </Prop>
                  ),
              )}
            </PropList>
          </Panel>
          {project.milestones.length > 0 && (
            <Panel className="mt-4">
              <PanelHeader title={t("project.milestones")} className="mb-1" />
              <Milestones milestones={project.milestones} />
            </Panel>
          )}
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
