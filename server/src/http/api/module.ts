// REST API under /api/v1: one route per business function. Reads need an actor, writes an
// actor with write access; the business layer checks spaces and reserved actions itself.
import type { Hono } from "hono";
import {
  ActivityParams,
  API_BASE,
  OverviewParams,
  ProjectListParams,
  RequestListParams,
  SearchParams,
  TicketListParams,
} from "#shared/api.ts";
import type { Deps, ServerModule } from "../../app.ts";
import { type AppEnv, requireActor } from "../../auth/actor.ts";
import {
  addAttachment,
  addComment,
  addLink,
  answerRequest,
  askOwner,
  createLabel,
  createMilestone,
  createProject,
  createSpace,
  createTicket,
  createTickets,
  deleteLabel,
  deleteMilestone,
  editComment,
  getOverview,
  getProject,
  getTicket,
  listActivity,
  listActors,
  listLabels,
  listProjects,
  listRequests,
  listSpaces,
  listTickets,
  removeAttachment,
  removeLink,
  searchTickets,
  updateLabel,
  updateMilestone,
  updateProject,
  updateTicket,
  withdrawRequest,
} from "../../core/index.ts";
import {
  body,
  type Guard,
  idParam,
  labelParam,
  projectParam,
  query,
  ticketParam,
} from "./request.ts";

function routes(app: Hono<AppEnv>, deps: Deps, guard: Guard): void {
  const { db } = deps;
  const read = guard(deps, "read");
  const write = guard(deps, "write");
  const api = API_BASE;

  // ----- overview, spaces, labels, actors -----
  app.get(`${api}/overview`, read, (c) =>
    c.json(getOverview(db, c.get("actor"), query(c, OverviewParams))),
  );
  app.get(`${api}/spaces`, read, (c) => c.json({ items: listSpaces(db, c.get("actor")) }));
  app.post(`${api}/spaces`, write, async (c) =>
    c.json(createSpace(db, c.get("actor"), await body(c)), 201),
  );
  app.get(`${api}/labels`, read, (c) => c.json({ items: listLabels(db, c.get("actor")) }));
  app.post(`${api}/labels`, write, async (c) =>
    c.json(createLabel(db, c.get("actor"), await body(c)), 201),
  );
  app.patch(`${api}/labels/:name`, write, async (c) =>
    c.json(updateLabel(db, c.get("actor"), labelParam(c), await body(c))),
  );
  app.delete(`${api}/labels/:name`, write, (c) => {
    deleteLabel(db, c.get("actor"), labelParam(c));
    return c.body(null, 204);
  });
  app.get(`${api}/actors`, read, (c) =>
    c.json({ items: listActors(db).map(({ id, kind, name }) => ({ id, kind, name })) }),
  );

  // ----- tickets -----
  app.get(`${api}/tickets`, read, (c) =>
    c.json(listTickets(db, c.get("actor"), query(c, TicketListParams))),
  );
  app.post(`${api}/tickets`, write, async (c) =>
    c.json(createTicket(db, c.get("actor"), await body(c)), 201),
  );
  app.post(`${api}/tickets/batch`, write, async (c) =>
    c.json(createTickets(db, c.get("actor"), await body(c)), 201),
  );
  app.get(`${api}/tickets/:key`, read, (c) =>
    c.json(getTicket(db, c.get("actor"), ticketParam(c))),
  );
  app.patch(`${api}/tickets/:key`, write, async (c) =>
    c.json(updateTicket(db, c.get("actor"), ticketParam(c), await body(c))),
  );
  app.post(`${api}/tickets/:key/links`, write, async (c) =>
    c.json(addLink(db, c.get("actor"), ticketParam(c), await body(c)), 201),
  );
  app.delete(`${api}/tickets/:key/links/:id`, write, (c) => {
    removeLink(db, c.get("actor"), ticketParam(c), idParam(c));
    return c.body(null, 204);
  });
  app.post(`${api}/tickets/:key/attachments`, write, async (c) =>
    c.json(addAttachment(db, c.get("actor"), ticketParam(c), await body(c)), 201),
  );
  app.delete(`${api}/tickets/:key/attachments/:id`, write, (c) => {
    removeAttachment(db, c.get("actor"), ticketParam(c), idParam(c));
    return c.body(null, 204);
  });
  app.post(`${api}/tickets/:key/comments`, write, async (c) =>
    c.json(addComment(db, c.get("actor"), { ...(await body(c)), ticket: ticketParam(c) }), 201),
  );
  app.post(`${api}/tickets/:key/requests`, write, async (c) =>
    c.json(askOwner(db, c.get("actor"), { ...(await body(c)), ticket: ticketParam(c) }), 201),
  );
  app.get(`${api}/search`, read, (c) =>
    c.json({ items: searchTickets(db, c.get("actor"), query(c, SearchParams)) }),
  );
  app.get(`${api}/activity`, read, (c) =>
    c.json(listActivity(db, c.get("actor"), query(c, ActivityParams))),
  );
  app.patch(`${api}/comments/:id`, write, async (c) =>
    c.json(editComment(db, c.get("actor"), idParam(c), await body(c))),
  );

  // ----- projects and milestones -----
  app.get(`${api}/projects`, read, (c) =>
    c.json({ items: listProjects(db, c.get("actor"), query(c, ProjectListParams)) }),
  );
  app.post(`${api}/projects`, write, async (c) =>
    c.json(createProject(db, c.get("actor"), await body(c)), 201),
  );
  app.get(`${api}/projects/:key`, read, (c) =>
    c.json(getProject(db, c.get("actor"), projectParam(c))),
  );
  app.patch(`${api}/projects/:key`, write, async (c) =>
    c.json(updateProject(db, c.get("actor"), projectParam(c), await body(c))),
  );
  app.post(`${api}/projects/:key/comments`, write, async (c) =>
    c.json(
      addComment(db, c.get("actor"), {
        ...(await body(c)),
        project: projectParam(c),
      }),
      201,
    ),
  );
  app.post(`${api}/projects/:key/milestones`, write, async (c) =>
    c.json(createMilestone(db, c.get("actor"), projectParam(c), await body(c)), 201),
  );
  app.patch(`${api}/milestones/:id`, write, async (c) =>
    c.json(updateMilestone(db, c.get("actor"), idParam(c), await body(c))),
  );
  app.delete(`${api}/milestones/:id`, write, (c) =>
    c.json(deleteMilestone(db, c.get("actor"), idParam(c))),
  );

  // ----- requests to the owner -----
  app.get(`${api}/requests`, read, (c) =>
    c.json({ items: listRequests(db, c.get("actor"), query(c, RequestListParams)) }),
  );
  app.post(`${api}/requests/:id/answer`, write, async (c) =>
    c.json(answerRequest(db, c.get("actor"), idParam(c), await body(c))),
  );
  app.post(`${api}/requests/:id/withdraw`, write, (c) =>
    c.json(withdrawRequest(db, c.get("actor"), idParam(c))),
  );
}

export function createApiModule(guard: Guard = requireActor): ServerModule {
  return { name: "api", register: (app, deps) => routes(app, deps, guard) };
}

export const apiModule = createApiModule();
