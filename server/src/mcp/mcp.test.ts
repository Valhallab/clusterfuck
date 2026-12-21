import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { Hono } from "hono";
import { createApp } from "../app.ts";
import type { Actor, AppEnv } from "../auth/actor.ts";
import { Browser, enroll, ORIGIN, testApp } from "../auth/testkit.ts";
import {
  answerRequest,
  askOwner,
  createTickets,
  getTicket,
  listActivity,
  listProjects,
} from "../core/index.ts";
import { loadEnv } from "../env.ts";
import { mount as mountWith, onRequest, TEST_TOKEN } from "../http/api/testing.ts";
import { countQueries, type World, world } from "../test/helpers.ts";
import { LINE_MAX } from "./format.ts";
import { createMcpModule } from "./module.ts";
import { call } from "./server.ts";
import { TOOLS } from "./tools.ts";

const URL_MCP = new URL("http://nova.test/mcp");
const MODERN = "2026-07-28";
type Era = "legacy" | { pin: string };
const ERAS: { name: string; mode: Era }[] = [
  { name: "2025 era", mode: "legacy" },
  { name: `${MODERN} era`, mode: { pin: MODERN } },
];

const mount = (w: World, actor: Actor) => mountWith(w.db, actor, createMcpModule);

type Seen = { method: string; status: number; type: string | null; session: string | null };
type Sent = { headers: Headers; body: string };

async function connect(
  app: Hono<AppEnv>,
  mode: Era = "legacy",
  headers: Record<string, string> = {},
) {
  const seen: Seen[] = [];
  const sent: Sent[] = [];
  const client = new Client(
    { name: "nova-test", version: "1.0.0" },
    { versionNegotiation: { mode } },
  );
  const transport = new StreamableHTTPClientTransport(URL_MCP, {
    requestInit: { headers },
    fetch: async (url, init) => {
      sent.push({ headers: new Headers(init?.headers), body: String(init?.body ?? "") });
      const res = await app.request(String(url), init as RequestInit);
      seen.push({
        method: init?.method ?? "GET",
        status: res.status,
        type: res.headers.get("content-type"),
        session: res.headers.get("mcp-session-id"),
      });
      return res;
    },
  });
  await client.connect(transport);
  // The client only checks results against output schemas it has already listed.
  await client.listTools();
  return { client, seen, sent };
}

/** Calls a tool; the client checks the structured result against the advertised outputSchema. */
async function tool(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  const content = r.content as { type: string; text: string }[];
  assert.equal(content.length, 1);
  assert.equal(content[0]?.type, "text");
  return {
    isError: r.isError === true,
    text: content[0]?.text ?? "",
    data: r.structuredContent as Record<string, unknown>,
  };
}

async function ok(client: Client, name: string, args: Record<string, unknown> = {}) {
  const r = await tool(client, name, args);
  assert.equal(r.isError, false, `${name}: ${r.text}`);
  return r;
}

async function refused(client: Client, name: string, args: Record<string, unknown>) {
  const r = await tool(client, name, args);
  assert.equal(r.isError, true, `${name} should be refused`);
  assert.equal(r.data, undefined);
  return r.text;
}

// biome-ignore lint/suspicious/noExplicitAny: test data access
const pick = (v: unknown, ...path: (string | number)[]): any =>
  // biome-ignore lint/suspicious/noExplicitAny: test data access
  path.reduce<any>((o, k) => o?.[k], v);

/** One field of every item of a list in a result. */
const pluck = (data: unknown, list: string, field: string): unknown[] =>
  pick(data, list).map((item: Record<string, unknown>) => item[field]);

for (const era of ERAS) {
  describe(`MCP tools, ${era.name}`, () => {
    let w: World;
    let client: Client;
    let seen: Seen[];

    before(async () => {
      w = world();
      ({ client, seen } = await connect(mount(w, w.agent), era.mode));
    });

    it("answers in JSON only, without a session", async () => {
      await ok(client, "orient");
      assert.ok(seen.length >= 2);
      for (const s of seen) {
        // The 2025 client tries GET for a server stream; it gets 405, as the spec allows.
        if (s.method === "GET") assert.equal(s.status, 405);
        else assert.ok(s.status === 200 || s.status === 202, `${s.method} ${s.status}`);
        if (s.status === 200) assert.match(s.type ?? "", /^application\/json/);
        assert.equal(s.session, null);
      }
    });

    it("orient: who I am, spaces, states, labels, no projects yet", async () => {
      const r = await ok(client, "orient");
      assert.deepEqual(r.data.me, {
        id: w.agent.id,
        kind: "agent",
        name: "Nova Agent",
        label: "Run NV-1",
        canWrite: true,
        spaces: "all",
      });
      assert.deepEqual(pluck(r.data, "spaces", "key"), ["LAB", "NV"]);
      assert.deepEqual(r.data.labels, ["Bug", "Chore", "Feature"]);
      assert.deepEqual(r.data.projects, []);
      assert.match(r.text, /^You: Nova Agent \(agent #\d+\), label "Run NV-1", read and write/);
      assert.match(r.text, /Open projects: none/);
    });

    it("create_tickets: a feature of three linked tickets, refs resolved", async () => {
      const r = await ok(client, "create_tickets", {
        as: "Run NV-8",
        tickets: [
          {
            ref: "feat",
            space: "NV",
            title: "Nova sign-in",
            labels: ["Feature"],
            priority: "high",
          },
          { ref: "form", space: "nv", title: "Sign-in form", parent: "feat", description: "Form." },
          {
            space: "NV",
            title: "Sign-in tests",
            parent: "feat",
            links: [{ kind: "blocked_by", target: "form" }],
          },
        ],
      });
      assert.deepEqual(r.data.keys, ["NV-1", "NV-2", "NV-3"]);
      assert.deepEqual(r.data.refs, { feat: "NV-1", form: "NV-2" });
      assert.equal(r.text, "Created NV-1 (feat), NV-2 (form), NV-3.");
      const t = getTicket(w.db, w.owner, "NV-3");
      assert.deepEqual(
        t.links.map((l) => [l.kind, l.ticket.key]),
        [["blocked_by", "NV-2"]],
      );
      const activity = listActivity(w.db, w.owner, { ticket: "NV-1" }).items;
      assert.ok(activity.every((a) => a.actorLabel === "Run NV-8"));
    });

    it("list_tickets: one short line per ticket, filters, cursor", async () => {
      const all = await ok(client, "list_tickets", { space: ["NV"], state: ["open"] });
      assert.equal(pick(all.data, "items").length, 3);
      const lines = all.text.split("\n");
      assert.equal(lines.length, 3);
      for (const l of lines) assert.ok(l.length <= LINE_MAX, l);
      assert.match(all.text, /^NV-\d+ backlog/m);
      const feature = await ok(client, "list_tickets", { label: ["Feature"] });
      assert.deepEqual(pluck(feature.data, "items", "key"), ["NV-1"]);
      const children = await ok(client, "list_tickets", { parent: "NV-1", sort: "number" });
      assert.deepEqual(pluck(children.data, "items", "key"), ["NV-3", "NV-2"]);
      const first = await ok(client, "list_tickets", { limit: 2 });
      assert.equal(pick(first.data, "items").length, 2);
      assert.match(first.text, /More: cursor \S+$/);
      const next = await ok(client, "list_tickets", { limit: 2, cursor: first.data.nextCursor });
      assert.equal(pick(next.data, "items").length, 1);
      assert.equal(next.data.nextCursor, undefined);
    });

    it("list_tickets: a long title stays short, in the text and in the data", async () => {
      createTickets(w.db, w.owner, { tickets: [{ space: "LAB", title: "x".repeat(300) }] });
      const r = await ok(client, "list_tickets", { space: ["LAB"] });
      assert.ok(r.text.length <= LINE_MAX);
      assert.match(r.text, /…/);
      const row = pick(r.data, "items", 0);
      assert.deepEqual(Object.keys(row), ["key", "state", "title"]);
      assert.equal(r.text, `${row.key} ${row.state} ${row.title}`);
      // The structured row is what some clients show the model: a line plus its JSON keys.
      assert.ok(JSON.stringify(row).length <= LINE_MAX + 60);
    });

    it("search: full text, exact id first", async () => {
      const r = await ok(client, "search", { q: "sign-in form" });
      assert.equal(pick(r.data, "items", 0, "key"), "NV-2");
      const exact = await ok(client, "search", { q: "NV-3" });
      assert.equal(pick(exact.data, "items", 0, "key"), "NV-3");
      const none = await ok(client, "search", { q: "nothing like this" });
      assert.deepEqual(none.data.items, []);
    });

    it("update_ticket: state, comment and label in one call, with the session label", async () => {
      const r = await ok(client, "update_ticket", {
        key: "nv-2",
        state: "in_progress",
        addLabels: ["Bug"],
        comment: "Started on the form.",
        as: "Run NV-9",
      });
      assert.equal(r.data.state, "in_progress");
      assert.deepEqual(r.data.labels, ["Bug"]);
      assert.equal(typeof r.data.comment, "number");
      assert.match(r.text, /^Updated NV-2 in_progress/);
      assert.match(r.text, /Comment #\d+ added\./);
      const activity = listActivity(w.db, w.owner, { ticket: "NV-2" }).items;
      assert.ok(activity.some((a) => a.kind === "state" && a.actorLabel === "Run NV-9"));
    });

    it("update_ticket: links added and removed, null clears", async () => {
      const added = await ok(client, "update_ticket", {
        key: "NV-1",
        addLinks: [{ kind: "related", target: "NV-3" }],
        dueDate: "2027-01-15",
      });
      const link = pick(added.data, "links", 0);
      assert.equal(link.ticket.key, "NV-3");
      const removed = await ok(client, "update_ticket", {
        key: "NV-1",
        removeLinks: [link.id],
        dueDate: null,
      });
      assert.deepEqual(removed.data.links, []);
      assert.equal(getTicket(w.db, w.owner, "NV-1").dueDate, null);
      const nothing = await refused(client, "update_ticket", { key: "NV-1" });
      assert.match(nothing, /^invalid: nothing to change/);
    });

    it("get_ticket: full ticket, last 3 comments by default, options", async () => {
      for (const n of [1, 2, 3, 4])
        await ok(client, "update_ticket", { key: "NV-1", comment: `Note ${n}` });
      const r = await ok(client, "get_ticket", { key: "NV-1" });
      assert.equal(r.data.commentCount, 4);
      assert.deepEqual(pluck(r.data, "comments", "body"), ["Note 2", "Note 3", "Note 4"]);
      assert.deepEqual(pluck(r.data, "children", "key"), ["NV-2", "NV-3"]);
      assert.equal(r.data.activity, undefined);
      assert.match(r.text, /^# NV-1 Nova sign-in/);
      assert.match(r.text, /Comments \(last 3 of 4\)/);
      const all = await ok(client, "get_ticket", { key: "NV-1", comments: "all", activity: true });
      assert.equal(pick(all.data, "comments").length, 4);
      assert.ok(pick(all.data, "activity").length > 0);
      assert.match(all.text, /## Activity/);
      const none = await ok(client, "get_ticket", { key: "NV-1", comments: "none" });
      assert.deepEqual(none.data.comments, []);
      await ok(client, "update_ticket", { key: "NV-2", description: "y".repeat(500) });
      const cut = await ok(client, "get_ticket", { key: "NV-2", truncate: 100 });
      assert.match(cut.text, /… \[\+\d+ chars\]/);
      assert.equal(pick(cut.data, "description"), `${"y".repeat(100)}… [+400 chars]`);
    });

    it("save_project: create with milestones and a comment, then change", async () => {
      const created = await ok(client, "save_project", {
        space: "NV",
        name: "Nova launch",
        summary: "First public version.",
        targetDate: "2027-03-01",
        milestones: [{ name: "Beta" }, { name: "GA", targetDate: "2027-03-01" }],
        comment: "Kick-off.",
      });
      const key = created.data.key as string;
      assert.match(key, /^P-NV-\d+$/);
      assert.deepEqual(pluck(created.data, "milestones", "name"), ["Beta", "GA"]);
      assert.equal(typeof created.data.comment, "number");
      const [beta, ga] = pick(created.data, "milestones") as { id: number }[];
      const changed = await ok(client, "save_project", {
        key,
        state: "in_progress",
        milestones: [
          { id: beta?.id, name: "Public beta" },
          { id: ga?.id, delete: true },
          { name: "RC" },
        ],
      });
      assert.equal(changed.data.state, "in_progress");
      assert.deepEqual(pluck(changed.data, "milestones", "name"), ["Public beta", "RC"]);
      assert.equal(changed.data.comment, null);
      assert.match(changed.text, /^Saved P-NV-\d+ in_progress/);
      const orient = await ok(client, "orient");
      assert.deepEqual(pluck(orient.data, "projects", "key"), [key]);
    });

    it("save_project: refuses mixed or missing keys", async () => {
      assert.match(
        await refused(client, "save_project", { name: "No space" }),
        /^invalid: space, name/,
      );
      assert.match(
        await refused(client, "save_project", { key: "P-NV-1", space: "LAB" }),
        /^invalid: space: /,
      );
      assert.match(
        await refused(client, "save_project", { key: "P-NV-1", milestones: [{ delete: true }] }),
        /^invalid: milestones\.0: id/,
      );
      assert.match(await refused(client, "save_project", { key: "P-NV-1" }), /nothing to change/);
    });

    it("get_project: summary, milestones, last comments", async () => {
      const r = await ok(client, "get_project", { key: "p-nv-1" });
      assert.equal(r.data.name, "Nova launch");
      assert.equal(r.data.commentCount, 1);
      assert.equal(pick(r.data, "milestones").length, 2);
      assert.match(r.text, /^# P-NV-1 Nova launch/);
    });

    it("ask_owner, list_requests, withdraw_request", async () => {
      const asked = await ok(client, "ask_owner", {
        ticket: "NV-2",
        question: "Dark or light form?",
        choices: ["Dark", "Light"],
        as: "Run NV-9",
      });
      assert.equal(asked.data.state, "open");
      assert.match(asked.text, /^Request #\d+ open on NV-2\.$/);
      const other = await ok(client, "ask_owner", { ticket: "NV-3", question: "Which runner?" });
      askOwner(w.db, w.nvOnly, { ticket: "NV-1", question: "Someone else's question?" });
      const all = await ok(client, "list_requests");
      assert.equal(pick(all.data, "items").length, 3);
      const mine = await ok(client, "list_requests", { mine: true });
      assert.equal(pick(mine.data, "items").length, 2);
      const orient = await ok(client, "orient");
      assert.equal(pick(orient.data, "requests").length, 2);
      answerRequest(w.db, w.owner, asked.data.id as number, {
        choice: "Dark",
        text: "Dark first.",
      });
      const answered = await ok(client, "list_requests", { state: "answered" });
      assert.equal(pick(answered.data, "items", 0, "answer", "choice"), "Dark");
      assert.match(answered.text, /→ Dark: Dark first\./);
      const withdrawn = await ok(client, "withdraw_request", { id: other.data.id });
      assert.equal(withdrawn.data.state, "withdrawn");
      const open = await ok(client, "list_requests", { ticket: "NV-3" });
      assert.deepEqual(open.data.items, []);
      assert.equal(open.text, "No requests.");
    });

    it("refuses bad input with a message naming the field", async () => {
      assert.match(await refused(client, "get_ticket", { key: "NV-404" }), /^not_found: /);
      assert.match(await refused(client, "get_ticket", { key: "NV-1", extra: true }), /extra/);
      const tooMany = Array.from({ length: 51 }, (_, i) => ({ space: "NV", title: `T${i}` }));
      const comment = "c".repeat(50_001);
      for (const [name, args, field] of [
        ["update_ticket", { key: "NV-1", comment: "x", as: "x".repeat(61) }, "as"],
        ["update_ticket", { key: "NV-1", comment: "x", as: "two\nlines" }, "as"],
        ["update_ticket", { key: "NV-1", comment }, "comment"],
        ["save_project", { key: "P-NV-1", comment }, "comment"],
        [
          "save_project",
          { key: "P-NV-1", milestones: [{ name: "Ok" }, { name: "n".repeat(201) }] },
          "milestones.1: name",
        ],
        [
          "update_ticket",
          { key: "NV-1", addLinks: [{ kind: "related", target: "NV2" }] },
          "addLinks.0: target",
        ],
        ["get_ticket", { key: "NV2" }, "key"],
        ["create_tickets", { tickets: tooMany }, "tickets"],
        [
          "create_tickets",
          { tickets: [{ space: "NV", title: "t".repeat(301) }] },
          "tickets.0.title",
        ],
        ["search", { q: "q".repeat(201) }, "q"],
      ] as const) {
        const text = await refused(client, name, args);
        assert.ok(text.startsWith(`invalid: ${field}: `), `${name}: ${text}`);
      }
    });

    it("keeps composed writes all or nothing", async () => {
      const before = getTicket(w.db, w.owner, "NV-1");
      const activityBefore = listActivity(w.db, w.owner, { ticket: "NV-1" }).items.length;
      const text = await refused(client, "update_ticket", {
        key: "NV-1",
        title: "Renamed by mistake",
        addLinks: [{ kind: "related", target: "NV-1" }],
        comment: "Should not stay.",
      });
      assert.match(text, /linked to itself/);
      const after = getTicket(w.db, w.owner, "NV-1");
      assert.equal(after.title, before.title);
      assert.equal(after.comments.length, before.comments.length);
      assert.equal(listActivity(w.db, w.owner, { ticket: "NV-1" }).items.length, activityBefore);
      const search = await ok(client, "search", { q: "renamed mistake" });
      assert.deepEqual(search.data.items, []);

      const projects = listProjects(w.db, w.owner).length;
      const create = await refused(client, "save_project", {
        space: "NV",
        name: "Half made",
        milestones: [{ name: "One" }, { description: "no name" }],
      });
      assert.match(create, /^invalid: milestones\.1: name/);
      assert.equal(listProjects(w.db, w.owner).length, projects);

      const change = await refused(client, "save_project", {
        key: "P-NV-1",
        name: "Renamed launch",
        milestones: [{ id: 9999, name: "Ghost" }],
      });
      assert.match(change, /^not_found: /);
      assert.equal(listProjects(w.db, w.owner)[0]?.name, "Nova launch");

      const batch = await refused(client, "create_tickets", {
        tickets: [
          { space: "NV", title: "Kept?" },
          { space: "NV", title: "Bad label", labels: ["Nope"] },
        ],
      });
      assert.match(batch, /^(invalid|not_found): /);
      const kept = await ok(client, "search", { q: "Kept" });
      assert.deepEqual(kept.data.items, []);
    });
  });
}

describe("MCP refusals", () => {
  it("refuses every write to a read-only actor, reads still work", async () => {
    const w = world();
    createTickets(w.db, w.owner, { tickets: [{ space: "NV", title: "Nova home" }] });
    const request = askOwner(w.db, w.agent, { ticket: "NV-1", question: "Which colour?" });
    const { client } = await connect(mount(w, w.reader));
    await ok(client, "get_ticket", { key: "NV-1" });
    const writes: [string, Record<string, unknown>][] = [
      ["create_tickets", { tickets: [{ space: "NV", title: "No" }] }],
      ["update_ticket", { key: "NV-1", title: "No" }],
      ["save_project", { space: "NV", name: "No" }],
      ["ask_owner", { ticket: "NV-1", question: "No?" }],
      ["withdraw_request", { id: request.id }],
    ];
    assert.deepEqual(
      writes.map(([n]) => n).sort(),
      TOOLS.filter((t) => t.write)
        .map((t) => t.name)
        .sort(),
    );
    for (const [name, args] of writes)
      assert.match(await refused(client, name, args), /^forbidden: /, name);
    assert.equal(getTicket(w.db, w.owner, "NV-1").title, "Nova home");
  });

  it("answers not_found for a space outside the actor's scope", async () => {
    const w = world();
    createTickets(w.db, w.owner, {
      tickets: [
        { space: "LAB", title: "Lab secret" },
        { space: "NV", title: "Nova visible" },
      ],
    });
    const { client } = await connect(mount(w, w.nvOnly));
    for (const [name, args] of [
      ["get_ticket", { key: "LAB-1" }],
      ["update_ticket", { key: "LAB-1", comment: "x" }],
      ["ask_owner", { ticket: "LAB-1", question: "x?" }],
      ["create_tickets", { tickets: [{ space: "LAB", title: "x" }] }],
      ["update_ticket", { key: "NV-1", addLinks: [{ kind: "related", target: "LAB-1" }] }],
    ] as const)
      assert.match(await refused(client, name, args), /^not_found: /, name);
    const search = await ok(client, "search", { q: "secret" });
    assert.deepEqual(search.data.items, []);
    const list = await ok(client, "list_tickets", {});
    assert.deepEqual(pluck(list.data, "items", "key"), ["NV-1"]);
    const orient = await ok(client, "orient");
    assert.deepEqual(pluck(orient.data, "spaces", "key"), ["NV"]);
  });

  it("refuses a request without a token, and GET or DELETE", async () => {
    const app = createApp({
      db: world().db,
      env: loadEnv({ NODE_ENV: "test", DEV_TOKEN: TEST_TOKEN }),
    });
    const init = {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    };
    assert.equal((await app.request("/mcp", init)).status, 401);
    const bad = { ...init, headers: { ...init.headers, authorization: "Bearer wrong" } };
    assert.equal((await app.request("/mcp", bad)).status, 401);
    const query = await app.request(`/mcp?token=${TEST_TOKEN}`, init);
    assert.equal(query.status, 401);
    // A cross-site form cannot post: only JSON bodies are read.
    const form = await app.request("/mcp", {
      ...init,
      headers: {
        ...init.headers,
        authorization: `Bearer ${TEST_TOKEN}`,
        "content-type": "text/plain",
      },
    });
    assert.equal(form.status, 415);
    for (const method of ["GET", "DELETE"]) {
      const res = await app.request("/mcp", {
        method,
        headers: { authorization: `Bearer ${TEST_TOKEN}` },
      });
      assert.equal(res.status, 405, method);
      assert.equal(res.headers.get("allow"), "POST");
    }
  });
});

describe("real credentials, through /mcp and /api/v1", () => {
  /** The owner signed in, one ticket in NV and one in LAB, and tokens made like in the settings. */
  async function setup() {
    const t = testApp();
    const { browser } = await enroll(t);
    for (const space of ["NV", "LAB"]) {
      await browser.post("/api/v1/spaces", { key: space, name: `Nova ${space}` });
      await browser.post("/api/v1/tickets", { space, title: `First of ${space}` });
    }
    const token = async (name: string, canWrite: boolean) => {
      const made = await browser.post("/auth/tokens", { name, canWrite, spaces: ["NV"] });
      assert.equal(made.status, 201, JSON.stringify(made.body));
      return { authorization: `Bearer ${made.body.secret}` };
    };
    return { t, browser, token };
  }

  for (const era of ERAS)
    it(`a read-only token limited to a space, ${era.name}`, async () => {
      const { t, token } = await setup();
      const bearer = await token("Nova reader", false);
      const { client } = await connect(t.app, era.mode, bearer);
      const { me } = (await ok(client, "orient")).data as { me: Record<string, unknown> };
      assert.deepEqual([me.name, me.canWrite, me.spaces], ["Nova reader", false, ["NV"]]);
      await ok(client, "get_ticket", { key: "NV-1" });
      assert.match(await refused(client, "get_ticket", { key: "LAB-1" }), /^not_found: /);
      const comment = { key: "NV-1", comment: "No" };
      assert.match(await refused(client, "update_ticket", comment), /^forbidden: /);

      const api = new Browser(t.app);
      assert.equal((await api.get("/api/v1/tickets/NV-1", bearer)).status, 200);
      const hidden = await api.get("/api/v1/tickets/LAB-1", bearer);
      assert.deepEqual([hidden.status, hidden.body.error?.code], [404, "not_found"]);
      const write = await api.post("/api/v1/tickets/NV-1/comments", { body: "No" }, bearer);
      assert.deepEqual([write.status, write.body.error?.code], [403, "forbidden"]);
    });

  it("a write token limited to a space: its name signs the work, revoking stops it", async () => {
    const { t, browser, token } = await setup();
    const bearer = await token("Nova builder", true);
    const { client } = await connect(t.app, "legacy", bearer);
    const tickets = [{ space: "NV", title: "From the agent" }];
    const made = await ok(client, "create_tickets", { tickets, as: "Sign-in form" });
    assert.deepEqual(made.data.keys, ["NV-2"]);
    const activity = await browser.get("/api/v1/activity?ticket=NV-2");
    const [created] = pick(activity.body, "items");
    assert.deepEqual([created.actor.name, created.actorLabel], ["Nova builder", "Sign-in form"]);
    const elsewhere = { tickets: [{ space: "LAB", title: "x" }] };
    assert.match(await refused(client, "create_tickets", elsewhere), /^not_found: /);

    const { tokens } = (await browser.get("/auth/tokens")).body as { tokens: { id: number }[] };
    assert.equal((await browser.del(`/auth/tokens/${tokens[0]?.id}`)).status, 204);
    await assert.rejects(client.callTool({ name: "orient", arguments: {} }), /401|credential/i);
  });

  it("the owner's session writes from our origin only, /mcp included", async () => {
    const { browser } = await setup();
    const asked = await browser.post("/api/v1/tickets/NV-1/requests", { question: "Which one?" });
    const withdraw = `/api/v1/requests/${asked.body.id}/withdraw`;
    const rpc = { jsonrpc: "2.0", id: 1, method: "tools/list" };
    const accept = { accept: "application/json, text/event-stream" };
    for (const origin of ["https://evil.test", "null"]) {
      assert.equal((await browser.post("/mcp", rpc, { ...accept, origin })).status, 403);
      // A route without a body: the origin is its only protection from a cross-site form.
      assert.equal((await browser.request("POST", withdraw, undefined, { origin })).status, 403);
    }
    assert.equal((await browser.post("/mcp", rpc, { ...accept, origin: ORIGIN })).status, 200);
    assert.equal((await browser.request("POST", withdraw)).status, 200);
  });
});

describe("MCP protocol", () => {
  it("lists the same tools in both eras", async () => {
    const w = world();
    const lists = [];
    for (const era of ERAS) {
      const { client } = await connect(mount(w, w.agent), era.mode);
      lists.push((await client.listTools()).tools);
    }
    assert.deepEqual(lists[0], lists[1]);
    assert.deepEqual(
      lists[0]?.map((t) => t.name),
      TOOLS.map((t) => t.name),
    );
  });

  it("refuses subscriptions: no stream stays open", async () => {
    const w = world();
    const { sent } = await connect(mount(w, w.agent), { pin: MODERN });
    const last = sent.at(-1);
    assert.ok(last);
    const message = JSON.parse(last.body);
    const headers = new Headers(last.headers);
    if (headers.has("mcp-method")) headers.set("mcp-method", "subscriptions/listen");
    const res = await mount(w, w.agent).request("/mcp", {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...message,
        method: "subscriptions/listen",
        params: { ...message.params, notifications: { toolsListChanged: true } },
      }),
    });
    assert.doesNotMatch(res.headers.get("content-type") ?? "", /event-stream/);
    const body = (await res.json()) as { error?: { message: string } };
    assert.match(body.error?.message ?? "", /Subscription limit reached/);
  });

  it("keeps the tool list small enough for an agent's context", async () => {
    const w = world();
    const { client } = await connect(mount(w, w.agent));
    const { tools } = await client.listTools();
    const modelFacing = JSON.stringify(
      tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
    );
    assert.ok(modelFacing.length < 6000, `tool list ${modelFacing.length} characters`);
    for (const t of tools) {
      const sentences = (t.description ?? "").split(/[.!?](?:\s|$)/).filter((s) => s.trim());
      assert.ok(sentences.length <= 2, `${t.name}: ${t.description}`);
      assert.equal(t.outputSchema?.type, "object", t.name);
      assert.equal(t.outputSchema?.additionalProperties, false, t.name);
    }
  });
});

describe("MCP query counts", () => {
  const ctx = (w: World) => ({
    db: w.db,
    env: loadEnv({ NODE_ENV: "test" }),
    actor: onRequest(w.agent),
  });
  const byName = (name: string) => {
    const t = TOOLS.find((x) => x.name === name);
    assert.ok(t);
    return t;
  };

  it("get_ticket and list_tickets do not grow with the data", () => {
    const w = world();
    createTickets(w.db, w.owner, {
      tickets: [
        { ref: "a", space: "NV", title: "Alpha" },
        { space: "NV", title: "Beta", parent: "a", links: [{ kind: "related", target: "a" }] },
      ],
    });
    const get = () => countQueries(w.db, () => call(byName("get_ticket"), ctx(w), { key: "NV-1" }));
    const list = () => countQueries(w.db, () => call(byName("list_tickets"), ctx(w), {}));
    const small = { get: get(), list: list() };
    const tickets = Array.from({ length: 20 }, (_, i) => ({
      space: "NV",
      title: `Gamma ${i}`,
      parent: "NV-1",
      labels: ["Bug", "Chore"],
      links: [{ kind: "blocks" as const, target: "NV-1" }],
    }));
    createTickets(w.db, w.owner, { tickets });
    for (let i = 0; i < 10; i++)
      call(byName("update_ticket"), ctx(w), { key: "NV-1", comment: `c${i}` });
    assert.deepEqual({ get: get(), list: list() }, small);
    assert.ok(small.get <= 7, `get_ticket: ${small.get} queries`);
    assert.equal(small.list, 1);
  });
});
