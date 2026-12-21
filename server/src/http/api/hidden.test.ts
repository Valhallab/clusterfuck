// "Exists but hidden" and "does not exist" must read the same: for an actor limited to a space,
// every route and tool that takes a key or an id gives the same answer to both, byte for byte
// once the identifier itself is masked. Otherwise trying identifiers maps the hidden spaces.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { z } from "zod";
import {
  ActivityParams,
  API_BASE,
  OverviewParams,
  ProjectListParams,
  RequestListParams,
  SearchParams,
  TicketListParams,
} from "#shared/api.ts";
import { CreateProjectInput, UpdateProjectInput } from "#shared/projects.ts";
import { SpaceInput } from "#shared/spaces.ts";
import {
  CreateTicketInput,
  CreateTicketsInput,
  LinkInput,
  UpdateTicketInput,
} from "#shared/tickets.ts";
import {
  addComment,
  addLink,
  askOwner,
  createMilestone,
  createProject,
  createTickets,
  deleteMilestone,
  updateProject,
  updateTicket,
} from "../../core/index.ts";
import { loadEnv } from "../../env.ts";
import { call } from "../../mcp/server.ts";
import { TOOLS } from "../../mcp/tools.ts";
import { type World, world } from "../../test/helpers.ts";
import { createApiModule } from "./module.ts";
import { mount, onRequest } from "./testing.ts";

/**
 * NV is visible to the limited actor, LAB is not. One thing of each kind in both. NV-2 sits in the
 * LAB project, which covered NV and no longer does: a visible ticket of a hidden project.
 */
function fixture() {
  const w = world();
  const { db, owner } = w;
  const fill = (space: string) => {
    const project = createProject(db, owner, { space, name: `${space} project` }).key;
    const milestone = createMilestone(db, owner, project, { name: "M" }).milestones[0]?.id ?? 0;
    const tickets = [{ space, title: `${space} ticket`, project, milestone }];
    const [ticket = ""] = createTickets(db, owner, { tickets }).keys;
    const comment = addComment(db, owner, { ticket, body: "On the ticket" }).id;
    const projectComment = addComment(db, owner, { project, body: "On the project" }).id;
    const request = askOwner(db, owner, { ticket, question: "Which one?" }).id;
    return { space, project, milestone, ticket, comment, projectComment, request };
  };
  const nv = fill("NV");
  const lab = fill("LAB");
  updateProject(db, owner, lab.project, { otherSpaces: ["NV"] });
  const { project, milestone } = lab;
  createTickets(db, owner, { tickets: [{ space: "NV", title: "Left", project, milestone }] });
  updateProject(db, owner, lab.project, { otherSpaces: [] });
  const link = addLink(db, owner, nv.ticket, { kind: "related", target: lab.ticket }).id;
  // Labels are shared by every space: nothing to hide, but changing one is refused the same way.
  return { w, tried: { ...lab, link, label: "Bug" } };
}

type Tried = ReturnType<typeof fixture>["tried"];
type Value = string | number;
/**
 * A route (`$` in the path or the query) or a tool name, the kind of thing tried, and the JSON
 * body or tool input holding its identifier.
 */
type Row = [call: string, what: keyof Tried, input?: (id: Value) => object];

/** Identifiers of nothing, for each kind of thing. */
const ABSENT: Record<keyof Tried, Value[]> = {
  space: ["ZZ"],
  ticket: ["LAB-987", "ZZ-1"],
  project: ["P-LAB-987", "P-ZZ-1"],
  milestone: [987],
  comment: [987],
  projectComment: [987],
  request: [987],
  link: [987],
  label: ["Nope"],
};

/** A batch of one ticket in NV, with these fields. */
const batch = (extra: object) => ({ tickets: [{ space: "NV", title: "x", ...extra }] });

const REST: Row[] = [
  // path
  ["GET /tickets/$", "ticket"],
  ["PATCH /tickets/$", "ticket", () => ({ title: "x" })],
  ["POST /tickets/$/links", "ticket", () => ({ kind: "related", target: "NV-1" })],
  ["DELETE /tickets/$/links/1", "ticket"],
  ["DELETE /tickets/NV-1/links/$", "link"],
  ["POST /tickets/$/attachments", "ticket", () => ({ title: "x", url: "https://nova.test/x" })],
  ["DELETE /tickets/$/attachments/1", "ticket"],
  ["POST /tickets/$/comments", "ticket", () => ({ body: "x" })],
  ["POST /tickets/$/requests", "ticket", () => ({ question: "x?" })],
  ["PATCH /comments/$", "comment", () => ({ body: "x" })],
  ["PATCH /comments/$", "projectComment", () => ({ body: "x" })],
  ["GET /projects/$", "project"],
  ["PATCH /projects/$", "project", () => ({ name: "x" })],
  ["POST /projects/$/comments", "project", () => ({ body: "x" })],
  ["POST /projects/$/milestones", "project", () => ({ name: "x" })],
  ["PATCH /milestones/$", "milestone", () => ({ name: "x" })],
  ["DELETE /milestones/$", "milestone"],
  ["POST /requests/$/answer", "request", () => ({ text: "x" })],
  ["POST /requests/$/withdraw", "request"],
  ["PATCH /labels/$", "label", () => ({ description: "x" })],
  ["DELETE /labels/$", "label"],
  // query string
  ["GET /tickets?space=$", "space"],
  ["GET /tickets?project=$", "project"],
  ["GET /tickets?milestone=$", "milestone"],
  ["GET /tickets?parent=$", "ticket"],
  ["GET /search?q=$", "ticket"],
  ["GET /search?q=ticket&space=$", "space"],
  ["GET /activity?ticket=$", "ticket"],
  ["GET /activity?project=$", "project"],
  ["GET /projects?space=$", "space"],
  ["GET /requests?ticket=$", "ticket"],
  ["GET /requests?space=$", "space"],
  ["GET /overview?space=$", "space"],
  // body
  ["POST /tickets", "space", (space) => ({ space, title: "x" })],
  ["POST /tickets", "project", (project) => ({ space: "NV", title: "x", project })],
  ["POST /tickets", "milestone", (milestone) => ({ space: "NV", title: "x", milestone })],
  ["POST /tickets", "ticket", (parent) => ({ space: "NV", title: "x", parent })],
  ["PATCH /tickets/NV-1", "project", (project) => ({ project })],
  ["PATCH /tickets/NV-1", "milestone", (milestone) => ({ milestone })],
  ["PATCH /tickets/NV-1", "ticket", (parent) => ({ parent })],
  ["POST /tickets/NV-1/links", "ticket", (target) => ({ kind: "blocks", target })],
  ["POST /tickets/batch", "space", (space) => batch({ space })],
  ["POST /tickets/batch", "project", (project) => batch({ project })],
  ["POST /tickets/batch", "milestone", (milestone) => batch({ milestone })],
  ["POST /tickets/batch", "ticket", (parent) => batch({ parent })],
  ["POST /tickets/batch", "ticket", (target) => batch({ links: [{ kind: "blocks", target }] })],
  ["POST /spaces", "space", (key) => ({ key, name: "x" })],
  ["POST /projects", "space", (space) => ({ space, name: "x" })],
  ["POST /projects", "space", (s) => ({ space: "NV", name: "x", otherSpaces: [s] })],
  ["PATCH /projects/P-NV-1", "space", (s) => ({ otherSpaces: [s] })],
];

const MCP: Row[] = [
  ["list_tickets", "space", (s) => ({ space: [s] })],
  ["list_tickets", "project", (project) => ({ project })],
  ["list_tickets", "milestone", (milestone) => ({ milestone })],
  ["list_tickets", "ticket", (parent) => ({ parent })],
  ["search", "ticket", (q) => ({ q })],
  ["search", "space", (s) => ({ q: "ticket", space: [s] })],
  ["get_ticket", "ticket", (key) => ({ key, activity: true })],
  ["create_tickets", "space", (space) => batch({ space })],
  ["create_tickets", "project", (project) => batch({ project })],
  ["create_tickets", "milestone", (milestone) => batch({ milestone })],
  ["create_tickets", "milestone", (milestone) => batch({ project: "P-NV-1", milestone })],
  ["create_tickets", "ticket", (parent) => batch({ parent })],
  ["create_tickets", "ticket", (target) => batch({ links: [{ kind: "blocks", target }] })],
  ["update_ticket", "ticket", (key) => ({ key, title: "x" })],
  ["update_ticket", "ticket", (parent) => ({ key: "NV-1", parent })],
  ["update_ticket", "project", (project) => ({ key: "NV-1", project })],
  ["update_ticket", "milestone", (milestone) => ({ key: "NV-1", milestone })],
  ["update_ticket", "ticket", (t) => ({ key: "NV-1", addLinks: [{ kind: "blocks", target: t }] })],
  ["update_ticket", "link", (link) => ({ key: "NV-1", removeLinks: [link] })],
  ["get_project", "project", (key) => ({ key })],
  ["save_project", "project", (key) => ({ key, name: "x" })],
  ["save_project", "space", (space) => ({ space, name: "x" })],
  ["save_project", "milestone", (id) => ({ key: "P-NV-1", milestones: [{ id, name: "x" }] })],
  ["save_project", "milestone", (id) => ({ key: "P-NV-1", milestones: [{ id, delete: true }] })],
  ["ask_owner", "ticket", (ticket) => ({ ticket, question: "x?" })],
  ["list_requests", "ticket", (ticket) => ({ ticket })],
  ["withdraw_request", "request", (id) => ({ id })],
];

type Who = "nvOnly" | "agent";

/** The whole answer to one call (a route or a tool name) by `who`, without the dates. */
async function send(w: World, who: Who, target: string, input?: object): Promise<string> {
  const undated = (text: string) => text.replaceAll(/\d{4}-\d\d-\d\d(T[\d:.]+Z)?/g, "<date>");
  const tool = TOOLS.find((t) => t.name === target);
  if (tool) {
    const ctx = { db: w.db, env: loadEnv({ NODE_ENV: "test" }), actor: onRequest(w[who]) };
    return undated(JSON.stringify(call(tool, ctx, { ...input })));
  }
  const [method = "", path = ""] = target.split(" ");
  const res = await mount(w.db, w[who], createApiModule).request(API_BASE + path, {
    method,
    headers: { "content-type": "application/json" },
    body: input && JSON.stringify(input),
  });
  return `${res.status} ${undated(await res.text())}`;
}

/** The answer to one row by `who`, on fresh data, without the identifier tried. */
async function answer([target, what, input]: Row, who: Who, absent?: Value) {
  const { w, tried } = fixture();
  const id = absent ?? tried[what];
  const text = await send(w, who, target.replace("$", String(id)), input?.(id));
  return text.replaceAll(new RegExp(`(?<![\\w-])${id}(?![\\w-])`, "g"), "<id>");
}

describe("hidden reads as missing, for an actor limited to a space", () => {
  for (const row of [...REST, ...MCP]) {
    const [target, what, input] = row;
    it(`${target} (${what})${input ? ` ${JSON.stringify(input("$"))}` : ""}`, async () => {
      const hidden = await answer(row, "nvOnly");
      for (const absent of ABSENT[what])
        assert.equal(hidden, await answer(row, "nvOnly", absent), String(absent));
      // The row proves something only if the thing is really there for an unlimited actor.
      assert.notEqual(
        await answer(row, "agent"),
        await answer(row, "agent", ABSENT[what][0]),
        "an unlimited actor sees no difference: this row proves nothing",
      );
    });
  }
});

// ---------- a visible ticket and a hidden project ----------

/**
 * Two projects that covered NV and no longer do, so hidden from the limited actor, with two
 * milestones each; `use` works with one of them while it still covers NV. Everything is done by
 * the agent: its activity is in the overview.
 */
function hiddenProjects(use: (w: World, project: string, milestones: number[]) => void, nth = 0) {
  const w = world();
  const { db, agent } = w;
  const made = ["Alpha", "Beta"].map((name) => {
    const { key } = createProject(db, agent, { space: "LAB", name, otherSpaces: ["NV"] });
    createMilestone(db, agent, key, { name: `${name} one` });
    const { milestones } = createMilestone(db, agent, key, { name: `${name} two` });
    return { key, milestones: milestones.map((m) => m.id) };
  });
  const chosen = made[nth];
  assert.ok(chosen);
  use(w, chosen.key, chosen.milestones);
  for (const { key } of made) updateProject(db, agent, key, { otherSpaces: [] });
  return w;
}

/** NV-1 sits in a hidden project, or in none. */
const held = (inProject: boolean) =>
  hiddenProjects(({ db, agent }, project, [milestone]) => {
    const place = inProject ? { project, milestone } : {};
    createTickets(db, agent, { tickets: [{ space: "NV", title: "Held", ...place }] });
  });

/** NV-1 went through the nth hidden project, by every kind of change that names it. */
const passed = (nth: number) =>
  hiddenProjects(({ db, agent }, project, [one = 0, two = 0]) => {
    const visible = createProject(db, agent, { space: "NV", name: "Seen" }).key;
    const { milestones } = createMilestone(db, agent, visible, { name: "Seen one" });
    createTickets(db, agent, { tickets: [{ space: "NV", title: "Passed" }] });
    const change = (patch: UpdateTicketInput) => updateTicket(db, agent, "NV-1", patch);
    change({ project, milestone: one });
    change({ milestone: two });
    change({ project: visible, milestone: milestones[0]?.id });
    change({ project, milestone: one });
    change({ project: null });
    change({ project, milestone: two });
    deleteMilestone(db, agent, two);
    change({ project: visible });
  }, nth);

/** A call, and two worlds that differ only by what the limited actor must not see. */
type Pair = [call: string, worlds: [() => World, () => World], input?: object];

const IN_OR_OUT: Pair[1] = [() => held(true), () => held(false)];
const ONE_OR_OTHER: Pair[1] = [() => passed(0), () => passed(1)];

const LEFT_BEHIND: Record<string, Pair[]> = {
  "a ticket in a hidden project reads as a ticket without project": [
    ["GET /tickets", IN_OR_OUT],
    ["GET /tickets/NV-1", IN_OR_OUT],
    ["PATCH /tickets/NV-1", IN_OR_OUT, { title: "x" }],
    ["list_tickets", IN_OR_OUT],
    ["get_ticket", IN_OR_OUT, { key: "NV-1", activity: true }],
    ["update_ticket", IN_OR_OUT, { key: "NV-1", title: "x" }],
  ],
  "activity reads the same whichever hidden project a ticket went through": [
    ["GET /activity", ONE_OR_OTHER],
    ["GET /activity?ticket=NV-1", ONE_OR_OTHER],
    ["GET /overview", ONE_OR_OTHER],
    ["get_ticket", ONE_OR_OTHER, { key: "NV-1", activity: true }],
  ],
};

for (const [rule, pairs] of Object.entries(LEFT_BEHIND))
  describe(rule, () => {
    for (const [target, [one, other], input] of pairs)
      it(target, async () => {
        assert.equal(
          await send(one(), "nvOnly", target, input),
          await send(other(), "nvOnly", target, input),
        );
        assert.notEqual(
          await send(one(), "agent", target, input),
          await send(other(), "agent", target, input),
          "an unlimited actor sees no difference: this row proves nothing",
        );
      });
  });

// ---------- is every identifier in the table? ----------

/** Fields that name nothing a space hides. Labels and actors are shared by every space. */
const PLAIN = new Set(
  `title description agentNotes state priority labels label addLabels removeLabels assignee askedBy
   ref kind gitBranch dueDate startDate targetDate archived includeArchived allProjects text sort order
   limit cursor updatedSince name summary content comment comments activity truncate delete question
   choices mine days timeZone actorKind as`.split(/\s+/),
);

/** Names of the fields of a schema that hold a value, at any depth. */
function fields(schema: z.ZodType): string[] {
  const found = new Set<string>();
  JSON.stringify(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), (key, value) => {
    if (key === "properties")
      for (const [name, field] of Object.entries(value))
        if (!JSON.stringify(field).includes('"properties"')) found.add(name);
    return value;
  });
  return [...found];
}

/** Names of the fields where the rows put the identifier (`$`), in the query string or the body. */
const triedFields = (rows: Row[]) =>
  rows.flatMap(([target, , input]) => [
    ...[...target.matchAll(/[?&](\w+)=\$/g)].map((m) => m[1]),
    ...[...JSON.stringify(input?.("$") ?? {}).matchAll(/"(\w+)":\[?"\$"/g)].map((m) => m[1]),
  ]);

const SCHEMAS: Record<string, z.ZodType> = {
  "GET /tickets": TicketListParams,
  "GET /search": SearchParams,
  "GET /activity": ActivityParams,
  "GET /projects": ProjectListParams,
  "GET /requests": RequestListParams,
  "GET /overview": OverviewParams,
  "POST /spaces": SpaceInput,
  "POST /tickets": CreateTicketInput,
  "PATCH /tickets/:": UpdateTicketInput,
  "POST /tickets/batch": CreateTicketsInput,
  "POST /tickets/:/links": LinkInput,
  "POST /projects": CreateProjectInput,
  "PATCH /projects/:": UpdateProjectInput,
};
/** Routes without any key or id. */
const NO_KEY = ["GET /spaces", "GET /labels", "POST /labels", "GET /actors"];

describe("the table above misses no identifier", () => {
  const shape = (target: string) =>
    target.replace(/\?.*/, "").replaceAll(/[A-Z-]+-1\b|\$|\b1\b/g, ":");
  const untried = (rows: Row[], schema: z.ZodType) => {
    const tried = new Set(triedFields(rows));
    return fields(schema).filter((f) => !PLAIN.has(f) && !tried.has(f));
  };

  it("REST: every route has a row, and every field that names something", () => {
    const { w } = fixture();
    const routes = mount(w.db, w.agent, createApiModule)
      .routes.filter((r) => r.path.startsWith(API_BASE))
      .map((r) => `${r.method} ${r.path.slice(API_BASE.length).replaceAll(/:\w+/g, ":")}`);
    const covered = new Set([...REST.map(([target]) => shape(target)), ...NO_KEY]);
    assert.deepEqual(
      routes.filter((r) => !covered.has(r)),
      [],
    );
    for (const [route, schema] of Object.entries(SCHEMAS))
      assert.deepEqual(
        untried(
          REST.filter(([t]) => shape(t) === route),
          schema,
        ),
        [],
        route,
      );
  });

  it("MCP: every field that names something", () => {
    for (const t of TOOLS)
      assert.deepEqual(
        untried(
          MCP.filter(([name]) => name === t.name),
          t.input,
        ),
        [],
        t.name,
      );
  });
});
