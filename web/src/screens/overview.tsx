import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef } from "react";
import { Link, useSearchParams } from "react-router";
import type { Activity as ActivityItem } from "#shared/activity.ts";
import type { Overview as OverviewData } from "#shared/overview.ts";
import type { ProjectSummary } from "#shared/projects.ts";
import { useT } from "@/i18n/index.ts";
import { countTickets } from "@/lib/filters.ts";
import { overviewQuery } from "@/lib/query.ts";
import { longMoment, shortDay, useNow, weekday } from "@/lib/time.ts";
import { keyPath, PATHS } from "@/shell/nav.ts";
import {
  Activity,
  ActivityEvent,
  Chip,
  type DotColumn,
  DotMatrix,
  Empty,
  Facts,
  Figure,
  Grid,
  Key,
  Legend,
  NeedList,
  PageHead,
  Panel,
  PanelHeader,
  ProjectRow,
  Readout,
  Rows,
  Segmented,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { recentAgents } from "./agents.ts";
import { Mono, nameOf, percent, Unread, useTitle, When, Who } from "./parts.tsx";
import { RequestCard } from "./request-card.tsx";
import { sentence } from "./sentences.tsx";

const PERIODS = ["7", "30", "90"] as const;
type Period = (typeof PERIODS)[number];
/** Days per column: 90 days take as many columns as 30. */
const STEP: Record<Period, number> = { "7": 1, "30": 1, "90": 3 };
const SHOWN = 3;

const total = (days: OverviewData["perDay"], what: "done" | "created") =>
  days.reduce((sum, day) => sum + day[what], 0);

function Closed({ data, period }: { data: OverviewData; period: Period }) {
  const t = useT();
  const now = useNow();
  const length = Number(period);
  const days = data.perDay.slice(-length);
  const before = data.perDay.slice(-2 * length, -length);
  const step = STEP[period];
  const columns: DotColumn[] = [];
  for (let i = 0; i < days.length; i += step) {
    const group = days.slice(i, i + step);
    columns.push({ solid: total(group, "done"), ring: total(group, "created") });
  }
  const closed = total(days, "done");
  const more = closed - total(before, "done");
  const last = days.length - 1;
  const axis =
    period === "7"
      ? days.map((day, i) => (i === last ? t("overview.today") : weekday(t.language, day.day)))
      : [0, 0.25, 0.5, 0.75, 1].map((at) =>
          at === 1
            ? t("overview.today")
            : shortDay(t.language, days[Math.round(at * last)]?.day ?? "", now),
        );
  return (
    <Panel>
      <PanelHeader title={t("overview.closed")}>
        <Legend
          items={[
            { label: t("overview.legend.closed"), mark: "solid" },
            { label: t("overview.legend.opened"), mark: "ring" },
          ]}
        />
      </PanelHeader>
      <Readout
        display={
          <Figure
            value={closed}
            label={t("overview.closed")}
            caption={
              more === 0
                ? t("overview.same")
                : t.plural(more > 0 ? "overview.more" : "overview.fewer", Math.abs(more))
            }
          />
        }
        facts={
          <Facts
            items={[
              { label: t("overview.open"), value: countTickets(data.counts) },
              { label: t("state.in_progress"), value: countTickets(data.counts, ["in_progress"]) },
              { label: t("state.in_review"), value: countTickets(data.counts, ["in_review"]) },
            ]}
          />
        }
      >
        <DotMatrix
          columns={columns}
          summary={t("overview.summary", {
            days: length,
            closed,
            opened: total(days, "created"),
          })}
          axis={axis}
        />
      </Readout>
    </Panel>
  );
}

function ForYou({ data }: { data: OverviewData }) {
  const t = useT();
  const place = useRef<HTMLDivElement>(null);
  const { count, latest } = data.openRequests;
  return (
    <Panel>
      <PanelHeader title={t("nav.inbox")} aside={count > 0 && <Chip>{count}</Chip>}>
        <Key asChild size="sm">
          <Link to={PATHS.inbox}>{t("overview.seeAll")}</Link>
        </Key>
      </PanelHeader>
      <div ref={place} tabIndex={-1} className="outline-none">
        {count === 0 ? (
          <Empty title={t("inbox.none")}>{t("inbox.none.text")}</Empty>
        ) : (
          <NeedList>
            {latest.slice(0, SHOWN).map((request) => (
              <RequestCard
                key={request.id}
                request={request}
                onAnswered={() => place.current?.focus({ preventScroll: true })}
              />
            ))}
          </NeedList>
        )}
      </div>
    </Panel>
  );
}

/** The last thing each agent did to each ticket: ten small changes in a row are one line. */
function lastOfEach(activity: readonly ActivityItem[]): ActivityItem[] {
  const seen = new Set<string>();
  return activity.filter((item) => {
    const key = `${nameOf(item.actor, item.actorLabel)} ${item.ticket ?? item.project}`;
    return !seen.has(key) && seen.add(key);
  });
}

function Agents({ data }: { data: OverviewData }) {
  const t = useT();
  const now = useNow();
  const items = lastOfEach(data.agentActivity).slice(0, 5);
  const active = recentAgents(data.agentActivity, now, t.language).filter(
    (agent) => agent.state === "live",
  ).length;
  return (
    <Panel>
      <PanelHeader title={t("nav.agents")}>
        {active > 0 && (
          <Legend items={[{ label: t.plural("overview.active", active), mark: "live" }]} />
        )}
      </PanelHeader>
      {items.length === 0 ? (
        <Empty
          title={t("overview.agents.none")}
          action={
            <Key asChild size="sm">
              <Link to={`${PATHS.settings}#tokens`}>{t("overview.agents.connect")}</Link>
            </Key>
          }
        >
          {t("overview.agents.none.text")}
        </Empty>
      ) : (
        <Activity>
          {items.map((item) => {
            const key = item.ticket ?? item.project ?? "";
            return (
              <ActivityEvent
                key={item.id}
                who={<Who actor={item.actor} />}
                name={nameOf(item.actor, item.actorLabel)}
                when={<When at={item.at} />}
              >
                {sentence(
                  t,
                  item,
                  <Link
                    to={keyPath(key)}
                    className="hit text-ink underline decoration-ink-3 underline-offset-2"
                  >
                    <Mono>{key}</Mono>
                  </Link>,
                  now,
                )}
              </ActivityEvent>
            );
          })}
        </Activity>
      )}
    </Panel>
  );
}

/** The running projects, those in progress before those only planned. */
function Projects({ projects }: { projects: readonly ProjectSummary[] }) {
  const t = useT();
  const sorted = [...projects].sort(
    (a, b) => Number(b.state === "in_progress") - Number(a.state === "in_progress"),
  );
  return (
    <Panel>
      <PanelHeader title={t("nav.projects")}>
        <Key asChild size="sm">
          <Link to={PATHS.projects}>{t("overview.allProjects")}</Link>
        </Key>
      </PanelHeader>
      {sorted.length === 0 ? (
        <Empty title={t("projects.none")}>{t("projects.none.text")}</Empty>
      ) : (
        <Rows>
          {sorted.slice(0, 6).map((project) => (
            <ProjectRow
              key={project.key}
              name={project.name}
              spaces={project.spaces.join(", ")}
              percent={percent(project)}
              link={<Link to={keyPath(project.key)} />}
            />
          ))}
        </Rows>
      )}
    </Panel>
  );
}

/** What waits for the person first, then what moved and where the projects stand. */
export default function Overview() {
  const t = useT();
  const now = useNow();
  const frame = useFrame();
  const [params, setParams] = useSearchParams();
  const period = PERIODS.find((days) => days === params.get("days")) ?? "30";
  const overview = useQuery(overviewQuery);
  const { data } = overview;
  useTitle(t("nav.overview"));
  return (
    <>
      <PageHead title={t("nav.overview")} subtitle={longMoment(t.language, now)}>
        <Segmented
          aria-label={t("overview.period")}
          fill
          className="desk:inline-flex desk:w-auto"
          value={period}
          onValueChange={(days) =>
            setParams(days === "30" ? {} : { days }, { replace: true, preventScrollReset: true })
          }
          options={PERIODS.map((days) => ({
            value: days,
            label: t("overview.days", { count: days }),
          }))}
        />
        <Key variant="primary" className="phone:hidden" onClick={() => frame.create()}>
          <Plus aria-hidden />
          {t("action.newTicket")}
        </Key>
      </PageHead>
      {!data ? (
        <Unread query={overview} className="min-h-90" />
      ) : (
        <Grid layout="overview" className="desk:items-start">
          {/* First in the page and on phones; on the right of a wide screen. */}
          <div className="grid min-w-0 gap-4 desk:order-2">
            <ForYou data={data} />
            <Agents data={data} />
          </div>
          <div className="grid min-w-0 gap-4">
            <Closed data={data} period={period} />
            <Projects projects={data.projects} />
          </div>
        </Grid>
      )}
    </>
  );
}
