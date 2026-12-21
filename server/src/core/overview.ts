import type { TicketState } from "#shared/common.ts";
import { type Overview, OverviewQuery } from "#shared/overview.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import { listActivity } from "./activity.ts";
import { jsonList, spaceScope } from "./base.ts";
import { parse } from "./errors.ts";
import { listProjects } from "./projects.ts";
import { listRequests } from "./requests.ts";

const DAY = 86_400_000;

/** Calendar day of an instant in a time zone, 'YYYY-MM-DD'. */
function dayIn(fmt: Intl.DateTimeFormat, ms: number): string {
  return fmt.format(ms);
}

/**
 * Figures of the overview: counts by space and state, tickets created and finished per day
 * over the period, project progress, open requests to the owner, latest agent activity.
 * Fixed query count whatever the data size.
 */
export function getOverview(
  db: Db,
  actor: Actor,
  query: OverviewQuery = {},
  now = Date.now(),
): Overview {
  const q = parse(OverviewQuery, query);
  const scope = spaceScope(actor, "s.key");
  const where = [scope.sql];
  const params: Param[] = [...scope.params];
  if (q.space) {
    where.push("s.key IN (SELECT value FROM json_each(?))");
    params.push(jsonList(q.space));
  }
  const cond = where.join(" AND ");

  const counts = db.all<{ space: string; state: TicketState; count: number }>(
    `SELECT s.key AS space, t.state, count(*) AS count FROM tickets t JOIN spaces s ON s.id = t.space_id
     WHERE ${cond} AND t.archived_at IS NULL GROUP BY s.key, t.state ORDER BY s.key, t.state`,
    ...params,
  );

  // Days of the period in the requested time zone, oldest first, today last.
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: q.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const days: string[] = [];
  for (let i = q.days - 1; i >= 0; i--) {
    const d = dayIn(fmt, now - i * DAY);
    if (days.at(-1) !== d) days.push(d);
  }
  const since = now - (q.days + 1) * DAY;
  const events = db.all<{ created_at: number; completed_at: number | null }>(
    `SELECT t.created_at, CASE WHEN t.state = 'done' THEN t.completed_at END AS completed_at
     FROM tickets t JOIN spaces s ON s.id = t.space_id
     WHERE ${cond} AND (t.created_at >= ? OR (t.state = 'done' AND t.completed_at >= ?))`,
    ...params,
    since,
    since,
  );
  const perDay = new Map(days.map((d) => [d, { day: d, created: 0, done: 0 }]));
  for (const e of events) {
    const c = perDay.get(dayIn(fmt, e.created_at));
    if (c) c.created++;
    if (e.completed_at !== null) {
      const d = perDay.get(dayIn(fmt, e.completed_at));
      if (d) d.done++;
    }
  }

  const projects = listProjects(db, actor, {
    state: ["planned", "in_progress"],
    ...(q.space ? { space: q.space } : {}),
  });
  const openCount = (
    db.get<{ n: number }>(
      `SELECT count(*) AS n FROM owner_requests r JOIN tickets t ON t.id = r.ticket_id
       JOIN spaces s ON s.id = t.space_id WHERE r.state = 'open' AND ${cond}`,
      ...params,
    ) as { n: number }
  ).n;
  return {
    counts,
    perDay: [...perDay.values()],
    projects,
    openRequests: {
      count: openCount,
      latest: listRequests(db, actor, {
        state: "open",
        limit: 10,
        ...(q.space ? { space: q.space } : {}),
      }),
    },
    agentActivity: listActivity(db, actor, { actorKind: "agent", limit: 20 }, q.space).items,
  };
}
