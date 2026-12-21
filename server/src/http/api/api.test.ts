import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import type { Hono } from "hono";
import type { z } from "zod";
import { Activity, ActivityPage } from "#shared/activity.ts";
import { ActorList, Items, ProjectList, RequestList, SearchResult } from "#shared/api.ts";
import { Comment } from "#shared/comments.ts";
import { Label } from "#shared/labels.ts";
import { Overview } from "#shared/overview.ts";
import { ProjectDetail } from "#shared/projects.ts";
import { OwnerRequest } from "#shared/requests.ts";
import { Space } from "#shared/spaces.ts";
import {
  Attachment,
  CreatedTickets,
  TicketDetail,
  TicketLink,
  TicketPage,
} from "#shared/tickets.ts";
import { createApp } from "../../app.ts";
import type { Actor, AppEnv } from "../../auth/actor.ts";
import { addComment, askOwner, createProject, createTickets } from "../../core/index.ts";
import { loadEnv } from "../../env.ts";
import { type World, world } from "../../test/helpers.ts";
import { createApiModule } from "./module.ts";
import { mount as mountWith, TEST_TOKEN } from "./testing.ts";

const mount = (w: World, actor: Actor) => mountWith(w.db, actor, createApiModule);

type Res = {
  status: number;
  json: Record<string, unknown> & { error?: { code: string; message: string } };
};

async function send(app: Hono<AppEnv>, method: string, path: string, body?: unknown): Promise<Res> {
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await app.request(`/api/v1${path}`, init);
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : {} };
}

/** The answer has the shape of `schema`, with no key the schema does not know. */
function shaped<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const parsed = schema.parse(value);
  assert.deepEqual(parsed, value);
  return parsed;
}

function expect(res: Res, status: number) {
  assert.equal(res.status, status, JSON.stringify(res.json));
  return res.json;
}

function refusal(res: Res, status: number, code: string, message?: RegExp) {
  assert.equal(res.status, status, JSON.stringify(res.json));
  assert.equal(res.json.error?.code, code);
  if (message) assert.match(res.json.error?.message ?? "", message);
}

describe("REST API routes", () => {
  let w: World;
  let app: Hono<AppEnv>;
  before(() => {
    w = world();
    app = mount(w, w.agent);
  });

  it("spaces, labels, actors", async () => {
    const spaces = shaped(Items(Space), expect(await send(app, "GET", "/spaces"), 200));
    assert.deepEqual(
      spaces.items.map((s) => s.key),
      ["LAB", "NV"],
    );
    shaped(Space, expect(await send(app, "POST", "/spaces", { key: "QA", name: "Nova QA" }), 201));
    const labels = expect(await send(app, "GET", "/labels"), 200);
    assert.equal((labels.items as unknown[]).length, 3);
    shaped(
      Label,
      expect(await send(app, "POST", "/labels", { name: "Docs", color: "#123456" }), 201),
    );
    const changed = shaped(
      Label,
      expect(await send(app, "PATCH", "/labels/Docs", { description: "Doc work" }), 200),
    );
    assert.equal(changed.description, "Doc work");
    expect(await send(app, "DELETE", "/labels/Docs"), 204);
    const actors = shaped(ActorList, expect(await send(app, "GET", "/actors"), 200));
    for (const a of actors.items) assert.deepEqual(Object.keys(a).sort(), ["id", "kind", "name"]);
    assert.ok(actors.items.some((a) => a.name === "Nova Owner"));
  });

  it("tickets: create, batch, list, read, change", async () => {
    const one = shaped(
      TicketDetail,
      expect(await send(app, "POST", "/tickets", { space: "NV", title: "Nova home" }), 201),
    );
    assert.equal(one.key, "NV-1");
    const batch = shaped(
      CreatedTickets,
      expect(
        await send(app, "POST", "/tickets/batch", {
          tickets: [
            { ref: "a", space: "NV", title: "Nova sign-in", labels: ["Feature"] },
            { space: "NV", title: "Sign-in form", parent: "a", labels: ["Bug"] },
          ],
        }),
        201,
      ),
    );
    assert.deepEqual(batch.keys, ["NV-2", "NV-3"]);
    const page = shaped(
      TicketPage,
      expect(await send(app, "GET", "/tickets?space=NV&limit=2"), 200),
    );
    assert.equal(page.items.length, 2);
    assert.ok(page.nextCursor);
    const rest = shaped(
      TicketPage,
      expect(
        await send(
          app,
          "GET",
          `/tickets?space=NV&limit=2&cursor=${encodeURIComponent(page.nextCursor)}`,
        ),
        200,
      ),
    );
    assert.equal(rest.items.length, 1);
    const labelled = shaped(
      TicketPage,
      expect(await send(app, "GET", "/tickets?label=Bug&label=Feature&state=open"), 200),
    );
    assert.deepEqual(labelled.items.map((t) => t.key).sort(), ["NV-2", "NV-3"]);
    const top = shaped(TicketPage, expect(await send(app, "GET", "/tickets?parent=none"), 200));
    assert.deepEqual(top.items.map((t) => t.key).sort(), ["NV-1", "NV-2"]);
    const read = shaped(TicketDetail, expect(await send(app, "GET", "/tickets/nv-3"), 200));
    assert.equal(read.parent?.key, "NV-2");
    const changed = shaped(
      TicketDetail,
      expect(
        await send(app, "PATCH", "/tickets/NV-3", { state: "in_progress", dueDate: "2027-01-10" }),
        200,
      ),
    );
    assert.equal(changed.state, "in_progress");
    assert.equal(changed.dueDate, "2027-01-10");
  });

  it("links, attachments, comments", async () => {
    const link = shaped(
      TicketLink,
      expect(
        await send(app, "POST", "/tickets/NV-1/links", { kind: "related", target: "nv-2" }),
        201,
      ),
    );
    assert.equal(link.ticket.key, "NV-2");
    expect(await send(app, "DELETE", `/tickets/NV-1/links/${link.id}`), 204);
    const att = shaped(
      Attachment,
      expect(
        await send(app, "POST", "/tickets/NV-1/attachments", {
          title: "Pull request",
          url: "https://example.com/nova/pull/1",
        }),
        201,
      ),
    );
    expect(await send(app, "DELETE", `/tickets/NV-1/attachments/${att.id}`), 204);
    const comment = shaped(
      Comment,
      expect(await send(app, "POST", "/tickets/NV-1/comments", { body: "First pass done." }), 201),
    );
    const edited = shaped(
      Comment,
      expect(
        await send(app, "PATCH", `/comments/${comment.id}`, { body: "First pass done, tested." }),
        200,
      ),
    );
    assert.equal(edited.body, "First pass done, tested.");
    const t = shaped(TicketDetail, expect(await send(app, "GET", "/tickets/NV-1"), 200));
    assert.deepEqual(t.links, []);
    assert.deepEqual(t.attachments, []);
    assert.equal(t.comments.length, 1);
  });

  it("search, activity, overview", async () => {
    const found = shaped(
      SearchResult,
      expect(await send(app, "GET", "/search?q=sign-in&limit=5"), 200),
    );
    assert.ok(found.items.some((h) => h.key === "NV-2"));
    const activity = shaped(
      ActivityPage,
      expect(await send(app, "GET", "/activity?ticket=NV-3&limit=2"), 200),
    );
    assert.equal(activity.items.length, 2);
    for (const a of activity.items) shaped(Activity, a);
    const overview = shaped(
      Overview,
      expect(await send(app, "GET", "/overview?days=7&space=NV"), 200),
    );
    assert.equal(overview.perDay.length, 7);
  });

  it("projects and milestones", async () => {
    const created = shaped(
      ProjectDetail,
      expect(await send(app, "POST", "/projects", { space: "NV", name: "Nova launch" }), 201),
    );
    const key = created.key;
    const list = shaped(
      ProjectList,
      expect(await send(app, "GET", "/projects?state=planned"), 200),
    );
    assert.deepEqual(
      list.items.map((p) => p.key),
      [key],
    );
    shaped(ProjectDetail, expect(await send(app, "GET", `/projects/${key.toLowerCase()}`), 200));
    const changed = shaped(
      ProjectDetail,
      expect(await send(app, "PATCH", `/projects/${key}`, { state: "in_progress" }), 200),
    );
    assert.equal(changed.state, "in_progress");
    shaped(
      Comment,
      expect(await send(app, "POST", `/projects/${key}/comments`, { body: "Kick-off." }), 201),
    );
    const withBeta = shaped(
      ProjectDetail,
      expect(await send(app, "POST", `/projects/${key}/milestones`, { name: "Beta" }), 201),
    );
    const beta = withBeta.milestones[0];
    assert.ok(beta);
    const renamed = shaped(
      ProjectDetail,
      expect(await send(app, "PATCH", `/milestones/${beta.id}`, { name: "Public beta" }), 200),
    );
    assert.equal(renamed.milestones[0]?.name, "Public beta");
    const without = shaped(
      ProjectDetail,
      expect(await send(app, "DELETE", `/milestones/${beta.id}`), 200),
    );
    assert.deepEqual(without.milestones, []);
    assert.equal(without.comments.length, 1);
  });

  it("requests: an agent asks and withdraws, only a human answers", async () => {
    const asked = shaped(
      OwnerRequest,
      expect(
        await send(app, "POST", "/tickets/NV-2/requests", {
          question: "Dark or light?",
          choices: ["Dark", "Light"],
        }),
        201,
      ),
    );
    const other = shaped(
      OwnerRequest,
      expect(await send(app, "POST", "/tickets/NV-3/requests", { question: "Which runner?" }), 201),
    );
    const mine = shaped(
      RequestList,
      expect(await send(app, "GET", `/requests?askedBy=${w.agent.id}`), 200),
    );
    assert.equal(mine.items.length, 2);
    refusal(
      await send(app, "POST", `/requests/${asked.id}/answer`, { choice: "Dark" }),
      403,
      "forbidden",
    );
    const owner = mount(w, w.owner);
    const answered = shaped(
      OwnerRequest,
      expect(await send(owner, "POST", `/requests/${asked.id}/answer`, { choice: "Dark" }), 200),
    );
    assert.equal(answered.state, "answered");
    const withdrawn = shaped(
      OwnerRequest,
      expect(await send(app, "POST", `/requests/${other.id}/withdraw`), 200),
    );
    assert.equal(withdrawn.state, "withdrawn");
    const open = shaped(RequestList, expect(await send(app, "GET", "/requests"), 200));
    assert.deepEqual(open.items, []);
    const done = shaped(
      RequestList,
      expect(await send(app, "GET", "/requests?state=answered"), 200),
    );
    assert.equal(done.items[0]?.answer?.choice, "Dark");
  });
});

describe("REST API input checks", () => {
  const w = world();
  createTickets(w.db, w.owner, { tickets: [{ space: "NV", title: "Nova home" }] });
  const app = mount(w, w.agent);

  it("refuses unknown or malformed query parameters, naming them", async () => {
    refusal(await send(app, "GET", "/tickets?nope=1"), 400, "invalid", /nope/);
    refusal(
      await send(app, "GET", "/tickets?includeArchived=yes"),
      400,
      "invalid",
      /includeArchived/,
    );
    refusal(await send(app, "GET", "/tickets?limit=ten"), 400, "invalid", /limit/);
    refusal(await send(app, "GET", "/tickets?limit=1000"), 400, "invalid", /limit/);
    refusal(await send(app, "GET", "/tickets?state=open&state=sleeping"), 400, "invalid", /state/);
    refusal(await send(app, "GET", "/search"), 400, "invalid", /q/);
    refusal(await send(app, "GET", "/overview?days=-1"), 400, "invalid", /days/);
    expect(await send(app, "GET", "/tickets?space=NV&space=LAB&includeArchived=true"), 200);
  });

  it("refuses oversized inputs, naming the field", async () => {
    refusal(
      await send(app, "POST", "/tickets", { space: "NV", title: "t".repeat(301) }),
      400,
      "invalid",
      /title/,
    );
    const tickets = Array.from({ length: 51 }, (_, i) => ({ space: "NV", title: `T${i}` }));
    refusal(await send(app, "POST", "/tickets/batch", { tickets }), 400, "invalid", /tickets/);
    refusal(await send(app, "GET", `/search?q=${"q".repeat(201)}`), 400, "invalid", /q/);
  });

  it("refuses malformed path keys and ids", async () => {
    refusal(await send(app, "GET", "/tickets/NV1"), 400, "invalid", /like NV-41$/);
    refusal(await send(app, "GET", "/tickets/NV-1;drop"), 400, "invalid");
    refusal(await send(app, "GET", "/projects/NV-1"), 400, "invalid", /like P-NV-3$/);
    const space = await send(app, "POST", "/spaces", { key: "1", name: "x" });
    refusal(space, 400, "invalid", /^key: .*e\.g\. NV$/);
    refusal(await send(app, "PATCH", "/milestones/abc", { name: "x" }), 400, "invalid");
    refusal(await send(app, "PATCH", "/milestones/0", { name: "x" }), 400, "invalid");
    refusal(await send(app, "GET", "/tickets/NV-404"), 404, "not_found");
  });

  it("takes only JSON objects as bodies", async () => {
    const post = (headers: Record<string, string>, body: string) =>
      app.request("/api/v1/tickets/NV-1/comments", { method: "POST", headers, body });
    const cases: [Record<string, string>, string, RegExp][] = [
      [{}, '{"body":"x"}', /Content-Type/],
      [{ "content-type": "text/plain" }, '{"body":"x"}', /Content-Type/],
      [{ "content-type": "application/x-www-form-urlencoded" }, "body=x", /Content-Type/],
      [{ "content-type": "application/json" }, "{body", /not valid JSON/],
      [{ "content-type": "application/json" }, '["x"]', /JSON object/],
      [{ "content-type": "application/json" }, "null", /JSON object/],
      [{ "content-type": "application/json" }, '{"body":"x","ticket":"LAB-9","extra":1}', /extra/],
    ];
    for (const [headers, body, message] of cases) {
      const res = await post(headers, body);
      const json = (await res.json()) as Res["json"];
      assert.equal(res.status, 400, body);
      assert.match(json.error?.message ?? "", message, body);
    }
    const ok = await post({ "content-type": "application/json; charset=utf-8" }, '{"body":"x"}');
    assert.equal(ok.status, 201);
  });

  it("does not let a body point a comment at another ticket", async () => {
    createTickets(w.db, w.owner, { tickets: [{ space: "NV", title: "Other" }] });
    const before = shaped(TicketDetail, expect(await send(app, "GET", "/tickets/NV-1"), 200));
    shaped(
      Comment,
      expect(await send(app, "POST", "/tickets/NV-1/comments", { body: "x", ticket: "NV-2" }), 201),
    );
    const after = shaped(TicketDetail, expect(await send(app, "GET", "/tickets/NV-1"), 200));
    assert.equal(after.comments.length, before.comments.length + 1);
    const other = shaped(TicketDetail, expect(await send(app, "GET", "/tickets/NV-2"), 200));
    assert.deepEqual(other.comments, []);
  });
});

describe("a comment the server refuses", () => {
  it("names the field that is missing or wrong", async () => {
    const w = world();
    createTickets(w.db, w.agent, { tickets: [{ space: "NV", title: "First" }] });
    createProject(w.db, w.agent, { space: "NV", name: "Nova" });
    const app = mount(w, w.agent);
    for (const path of ["/tickets/NV-1/comments", "/projects/P-NV-1/comments"])
      for (const [body, message] of [
        [{}, /^body: /],
        [{ body: 3 }, /^body: /],
        [{ body: " " }, /^body: must not be empty$/],
        [{ body: "x", text: "x" }, /"text"/],
      ] as const)
        refusal(await send(app, "POST", path, body), 400, "invalid", message);
    for (const target of [{}, { ticket: "NV-1", project: "P-NV-1" }])
      assert.throws(
        () => addComment(w.db, w.agent, { ...target, body: "x" } as never),
        /ticket, project: give one of the two/,
      );
  });
});

describe("REST API refusals", () => {
  const w = world();
  createTickets(w.db, w.owner, {
    tickets: [
      { space: "NV", title: "Nova visible" },
      { space: "LAB", title: "Lab secret" },
    ],
  });
  createProject(w.db, w.owner, { space: "LAB", name: "Lab project" });
  askOwner(w.db, w.owner, { ticket: "LAB-1", question: "Lab question?" });
  const real = createApp({
    db: w.db,
    env: loadEnv({ NODE_ENV: "test", DEV_TOKEN: TEST_TOKEN }),
  });
  const apiRoutes = real.routes.filter((r) => r.path.startsWith("/api/v1/") && r.method !== "ALL");
  const concrete = (path: string) =>
    path.replace(":key", "NV-1").replace(":id", "1").replace(":name", "Bug");

  it("covers every route of the module", () => {
    assert.ok(apiRoutes.length >= 35, `${apiRoutes.length} routes`);
  });

  it("answers 401 to every route without a valid token", async () => {
    for (const r of apiRoutes) {
      for (const headers of [{}, { authorization: "Bearer nope" }]) {
        const res = await real.request(concrete(r.path), {
          method: r.method,
          headers: { ...headers, "content-type": "application/json" },
          body: r.method === "GET" ? undefined : "{}",
        });
        assert.equal(res.status, 401, `${r.method} ${r.path}`);
      }
    }
    const inQuery = await real.request(`/api/v1/tickets?token=${TEST_TOKEN}`);
    assert.equal(inQuery.status, 401);
  });

  it("answers 403 to every write route for a read-only actor", async () => {
    const reader = mount(w, w.reader);
    const writes = apiRoutes.filter((r) => r.method !== "GET");
    assert.ok(writes.length >= 20);
    for (const r of writes) {
      const res = await reader.request(concrete(r.path), {
        method: r.method,
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 403, `${r.method} ${r.path}`);
    }
    expect(await send(reader, "GET", "/tickets/NV-1"), 200);
  });

  it("answers not_found for another space, and hides it from lists", async () => {
    const nv = mount(w, w.nvOnly);
    for (const [method, path, body] of [
      ["GET", "/tickets/LAB-1", undefined],
      ["PATCH", "/tickets/LAB-1", { title: "x" }],
      ["POST", "/tickets/LAB-1/comments", { body: "x" }],
      ["POST", "/tickets/LAB-1/requests", { question: "x?" }],
      ["POST", "/tickets/NV-1/links", { kind: "related", target: "LAB-1" }],
      ["GET", "/projects/P-LAB-1", undefined],
      ["GET", "/activity?ticket=LAB-1", undefined],
      ["POST", "/tickets", { space: "LAB", title: "x" }],
    ] as const)
      refusal(await send(nv, method, path, body), 404, "not_found", undefined);
    const tickets = shaped(TicketPage, expect(await send(nv, "GET", "/tickets"), 200));
    assert.deepEqual(
      tickets.items.map((t) => t.key),
      ["NV-1"],
    );
    const found = shaped(SearchResult, expect(await send(nv, "GET", "/search?q=secret"), 200));
    assert.deepEqual(found.items, []);
    const requests = shaped(RequestList, expect(await send(nv, "GET", "/requests"), 200));
    assert.deepEqual(requests.items, []);
    const projects = shaped(ProjectList, expect(await send(nv, "GET", "/projects"), 200));
    assert.deepEqual(projects.items, []);
  });
});

describe("REST API query counts", () => {
  it("lists in one query and reads a ticket in seven, whatever the data", async () => {
    const w = world();
    const app = mount(w, w.agent);
    createTickets(w.db, w.owner, {
      tickets: [
        { ref: "a", space: "NV", title: "Alpha", labels: ["Bug"] },
        { space: "NV", title: "Beta", parent: "a" },
      ],
    });
    const count = async (path: string) => {
      const before = w.db.queries;
      expect(await send(app, "GET", path), 200);
      return w.db.queries - before;
    };
    const small = { list: await count("/tickets"), get: await count("/tickets/NV-1") };
    createTickets(w.db, w.owner, {
      tickets: Array.from({ length: 20 }, (_, i) => ({
        space: "NV",
        title: `Gamma ${i}`,
        parent: "NV-1",
        labels: ["Bug", "Chore"],
        links: [{ kind: "blocks" as const, target: "NV-1" }],
      })),
    });
    assert.deepEqual({ list: await count("/tickets"), get: await count("/tickets/NV-1") }, small);
    assert.deepEqual(small, { list: 1, get: 7 });
  });
});
