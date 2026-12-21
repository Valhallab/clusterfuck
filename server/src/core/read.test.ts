// Search, projects and milestones, activity paging, overview.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countQueries, world } from "../test/helpers.ts";
import { listActivity } from "./activity.ts";
import { CoreError } from "./errors.ts";
import { getOverview } from "./overview.ts";
import {
  createMilestone,
  createProject,
  deleteMilestone,
  getProject,
  listProjects,
  updateMilestone,
  updateProject,
} from "./projects.ts";
import { askOwner } from "./requests.ts";
import { ftsQuery, searchTickets } from "./search.ts";
import { createTicket, getTicket, updateTicket } from "./tickets.ts";

const code = (c: CoreError["code"]) => (e: unknown) => e instanceof CoreError && e.code === c;

describe("search", () => {
  function seed() {
    const w = world();
    const { db, agent } = w;
    createTicket(db, agent, {
      space: "NV",
      title: "Café menu screen",
      description: "The main panel",
    });
    createTicket(db, agent, {
      space: "NV",
      title: "Overlay crash",
      agentNotes: "Stack trace in the café",
    });
    for (let i = 3; i <= 12; i++)
      createTicket(db, agent, { space: "NV", title: `Filler ${i}`, description: "mentions NV-2" });
    return w;
  }

  it("puts the exact identifier first, whatever the case", () => {
    const { db, agent } = seed();
    const hits = searchTickets(db, agent, { q: "nv-2" });
    assert.equal(hits[0]?.key, "NV-2");
    assert.equal(hits[0]?.snippet, "");
    assert.ok(hits.length > 1);
    assert.equal(new Set(hits.map((h) => h.key)).size, hits.length);
  });

  it("matches without accents, by prefix, in agent notes, with an excerpt", () => {
    const { db, agent } = seed();
    assert.deepEqual(
      searchTickets(db, agent, { q: "cafe men" }).map((h) => h.key),
      ["NV-1"],
    );
    assert.deepEqual(
      searchTickets(db, agent, { q: "pane" }).map((h) => h.key),
      ["NV-1"],
    );
    const notes = searchTickets(db, agent, { q: "stack" });
    assert.deepEqual(
      notes.map((h) => h.key),
      ["NV-2"],
    );
    assert.match(notes[0]?.snippet ?? "", /\[Stack\]/);
  });

  it("never interprets FTS5 syntax typed by the user", () => {
    const { db, agent } = seed();
    for (const q of ['"', "NEAR(a b", "title:x", "a OR b AND", "*", "-x", "^café", 'a"b', "()"])
      assert.doesNotThrow(() => searchTickets(db, agent, { q }), q);
    assert.equal(ftsQuery('say "hi" OR x*'), '"say" "hi" "OR" "x"*');
    assert.equal(ftsQuery("*** ()"), null);
    assert.throws(() => searchTickets(db, agent, { q: "  " }), code("invalid"));
  });
});

describe("projects", () => {
  it("get the next global number with their main space key", () => {
    const { db, agent } = world();
    assert.equal(createProject(db, agent, { space: "NV", name: "A" }).key, "P-NV-1");
    assert.equal(
      createProject(db, agent, { space: "LAB", name: "B", otherSpaces: ["NV", "LAB"] }).key,
      "P-LAB-2",
    );
    assert.deepEqual(getProject(db, agent, "P-LAB-2").spaces, ["LAB", "NV"]);
  });

  it("compute progress on read: done over tickets neither canceled nor duplicate", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "NV", name: "A" });
    const states = ["done", "done", "in_progress", "canceled", "duplicate", "backlog"] as const;
    for (const state of states)
      createTicket(db, agent, { space: "NV", title: state, state, project: "P-NV-1" });
    assert.deepEqual(getProject(db, agent, "P-NV-1").progress, { done: 2, total: 4 });
    assert.deepEqual(listProjects(db, agent)[0]?.progress, { done: 2, total: 4 });
  });

  it("date state changes and change only the given fields", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "NV", name: "A", summary: "S" });
    const p = updateProject(db, agent, "P-NV-1", {
      state: "in_progress",
      targetDate: "2027-01-31",
    });
    assert.ok(p.startedAt);
    assert.equal(p.summary, "S");
    assert.equal(p.targetDate, "2027-01-31");
    assert.ok(updateProject(db, agent, "P-NV-1", { state: "completed" }).completedAt);
    assert.equal(updateProject(db, agent, "P-NV-1", { state: "planned" }).startedAt, null);
    const kinds = listActivity(db, agent, { project: "P-NV-1" }).items.map((a) => a.kind);
    assert.deepEqual(kinds, ["state", "state", "project_updated", "state", "project_created"]);
  });

  it("order milestones, refuse duplicate names and detach tickets when one is deleted", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "NV", name: "A" });
    createMilestone(db, agent, "P-NV-1", { name: "First" });
    const p = createMilestone(db, agent, "P-NV-1", { name: "Second", targetDate: "2027-02-01" });
    assert.deepEqual(
      p.milestones.map((m) => [m.name, m.order]),
      [
        ["First", 0],
        ["Second", 1],
      ],
    );
    assert.throws(() => createMilestone(db, agent, "P-NV-1", { name: "First" }), code("conflict"));
    const second = p.milestones[1];
    assert.ok(second);
    updateMilestone(db, agent, second.id, { order: 0 });
    createTicket(db, agent, { space: "NV", title: "T", project: "P-NV-1", milestone: second.id });
    deleteMilestone(db, agent, second.id);
    const t = getTicket(db, agent, "NV-1");
    assert.equal(t.milestone, null);
    assert.equal(t.project?.key, "P-NV-1");
  });

  it("read in a fixed number of queries", () => {
    const { db, agent } = world();
    for (let i = 0; i < 5; i++) createProject(db, agent, { space: "NV", name: `P${i}` });
    assert.equal(
      countQueries(db, () => listProjects(db, agent)),
      1,
    );
    assert.equal(
      countQueries(db, () => getProject(db, agent, "P-NV-1")),
      3,
    );
  });
});

describe("activity", () => {
  it("pages newest first and filters by actor kind", () => {
    const { db, agent, owner } = world();
    createTicket(db, agent, { space: "NV", title: "A" });
    for (let i = 0; i < 9; i++) updateTicket(db, owner, "NV-1", { title: `A${i}` });
    const first = listActivity(db, owner, { ticket: "NV-1", limit: 4 });
    assert.equal(first.items[0]?.new, "A8");
    const keys: number[] = [];
    let cursor: string | undefined;
    do {
      const page = listActivity(db, owner, { ticket: "NV-1", limit: 4, cursor });
      keys.push(...page.items.map((a) => a.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);
    assert.equal(keys.length, 10);
    assert.equal(new Set(keys).size, 10);
    assert.deepEqual(
      listActivity(db, owner, { actorKind: "agent" }).items.map((a) => a.kind),
      ["created"],
    );
  });
});

describe("overview", () => {
  it("counts by state, per day in a time zone, projects and open requests", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "NV", name: "Alpha" });
    createTicket(db, agent, { space: "NV", title: "A", project: "P-NV-1" });
    createTicket(db, agent, { space: "NV", title: "B", state: "done", project: "P-NV-1" });
    createTicket(db, agent, { space: "LAB", title: "C" });
    askOwner(db, agent, { ticket: "NV-1", question: "Q?" });
    const at = (iso: string) => Date.parse(iso);
    // NV-1 created 2026-12-10 23:30 UTC = 2026-12-11 in Paris; NV-2 done on 2026-12-12.
    db.run(
      "UPDATE tickets SET created_at = ? WHERE number = 1 AND space_id = 1",
      at("2026-12-10T23:30:00Z"),
    );
    db.run(
      "UPDATE tickets SET created_at = ?, completed_at = ? WHERE number = 2",
      at("2026-12-01T10:00:00Z"),
      at("2026-12-12T10:00:00Z"),
    );
    db.run("UPDATE tickets SET created_at = ? WHERE space_id = 2", at("2026-11-01T10:00:00Z"));
    const now = at("2026-12-14T12:00:00Z");
    const o = getOverview(db, agent, { days: 7, timeZone: "Europe/Paris" }, now);
    assert.deepEqual(
      o.perDay.map((d) => d.day),
      [
        "2026-12-08",
        "2026-12-09",
        "2026-12-10",
        "2026-12-11",
        "2026-12-12",
        "2026-12-13",
        "2026-12-14",
      ],
    );
    assert.deepEqual(
      o.perDay.find((d) => d.day === "2026-12-11"),
      { day: "2026-12-11", created: 1, done: 0 },
    );
    assert.deepEqual(
      o.perDay.find((d) => d.day === "2026-12-12"),
      { day: "2026-12-12", created: 0, done: 1 },
    );
    assert.equal(
      getOverview(db, agent, { days: 7 }, now).perDay.find((d) => d.day === "2026-12-10")?.created,
      1,
    );
    assert.deepEqual(o.counts, [
      { space: "LAB", state: "backlog", count: 1 },
      { space: "NV", state: "backlog", count: 1 },
      { space: "NV", state: "done", count: 1 },
    ]);
    assert.deepEqual(
      o.projects.map((p) => [p.key, p.progress]),
      [["P-NV-1", { done: 1, total: 2 }]],
    );
    assert.equal(o.openRequests.count, 1);
    assert.ok(o.agentActivity.length > 0);
    assert.equal(o.perDay.length, 7);
    assert.throws(() => getOverview(db, agent, { timeZone: "Mars/Olympus" }), code("invalid"));
  });

  it("keeps the agent activity to the chosen spaces, without hiding what its rows name", () => {
    const { db, agent, nvOnly } = world();
    createProject(db, agent, { space: "NV", name: "Shared", otherSpaces: ["LAB"] });
    createProject(db, agent, { space: "LAB", name: "Lab" });
    createTicket(db, agent, { space: "LAB", title: "C" });
    createTicket(db, agent, { space: "NV", title: "A", parent: "LAB-1" });
    const rows = (actor = agent, space?: string[]) =>
      getOverview(db, actor, space && { space }).agentActivity.map((a) => [
        a.ticket ?? a.project,
        a.new,
      ]);
    const [parent, nv, lab] = [
      ["NV-1", "LAB-1"],
      ["NV-1", "backlog"],
      ["LAB-1", "backlog"],
    ];
    assert.deepEqual(rows(agent, ["NV"]), [parent, nv, ["P-NV-1", "Shared"]]);
    assert.deepEqual(rows(agent, ["LAB"]), [lab, ["P-LAB-2", "Lab"], ["P-NV-1", "Shared"]]);
    assert.equal(rows(agent, ["NV", "LAB"]).length, rows().length);
    // A hidden space filters like one that does not exist: P-NV-1 covers LAB, and nothing says so.
    assert.deepEqual(rows(nvOnly, ["LAB"]), []);
    assert.deepEqual(rows(nvOnly, ["ZZ"]), []);
  });

  it("reads in a fixed number of queries", () => {
    const { db, agent } = world();
    for (let i = 0; i < 20; i++)
      createTicket(db, agent, { space: "NV", title: `T${i}`, state: i % 2 ? "done" : "todo" });
    const n = countQueries(db, () => getOverview(db, agent));
    for (let i = 0; i < 20; i++) createTicket(db, agent, { space: "LAB", title: `U${i}` });
    assert.equal(
      countQueries(db, () => getOverview(db, agent)),
      n,
    );
  });
});
