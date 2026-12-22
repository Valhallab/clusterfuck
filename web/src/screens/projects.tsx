import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Fragment } from "react";
import { Link } from "react-router";
import { useT } from "@/i18n/index.ts";
import { PROJECT_STATES } from "@/lib/constants.ts";
import { projectsQuery } from "@/lib/query.ts";
import { keyPath } from "@/shell/nav.ts";
import {
  Empty,
  GroupHeader,
  Key,
  PageHead,
  Panel,
  ProjectRow,
  Rows,
  StateGlyph,
} from "@/ui/index.ts";
import { useFrame } from "./actions.ts";
import { PROJECT_MARK, percent, Unread, useTitle } from "./parts.tsx";

export default function Projects() {
  const t = useT();
  const frame = useFrame();
  const projects = useQuery(projectsQuery);
  const { data } = projects;
  useTitle(t("nav.projects"));
  const running = data?.filter((project) => project.state === "in_progress").length;
  return (
    <>
      <PageHead
        title={t("nav.projects")}
        subtitle={running === undefined ? " " : t.plural("projects.running", running)}
      >
        <Key
          variant="primary"
          className="phone:hidden"
          onClick={() => frame.add({ what: "project" })}
        >
          <Plus aria-hidden />
          {t("action.newProject")}
        </Key>
      </PageHead>
      {!data ? (
        <Unread query={projects} />
      ) : (
        <Panel>
          {data.length === 0 ? (
            <Empty title={t("projects.none")}>{t("projects.none.text")}</Empty>
          ) : (
            <Rows>
              {PROJECT_STATES.map((state) => {
                const some = data.filter((project) => project.state === state);
                if (some.length === 0) return null;
                return (
                  <Fragment key={state}>
                    <GroupHeader
                      level={2}
                      mark={<StateGlyph state={PROJECT_MARK[state]} decorative />}
                      count={some.length}
                    >
                      {t(`project.state.${state}`)}
                    </GroupHeader>
                    {some.map((project) => (
                      <ProjectRow
                        key={project.key}
                        name={project.name}
                        spaces={project.spaces.join(", ")}
                        count={`${project.progress.done}/${project.progress.total}`}
                        percent={percent(project)}
                        link={<Link to={keyPath(project.key)} />}
                      />
                    ))}
                  </Fragment>
                );
              })}
            </Rows>
          )}
        </Panel>
      )}
    </>
  );
}
