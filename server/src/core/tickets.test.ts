import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { countQueries, world } from "../test/helpers.ts";
import { listActivity } from "./activity.ts";
import { disableActor } from "./actors.ts";
import { CoreError } from "./errors.ts";
import { addLink } from "./links.ts";
import { createMilestone, createProject } from "./projects.ts";
import {
  createTicket,
  createTickets,
  getTicket,
  listTickets,
  stateDates,
  updateTicket,
} from "./tickets.ts";

const code = (c: CoreError["code"]) => (e: unknown) => e instanceof CoreError && e.code === c;

describe("ticket numbering", () => {
  it("gives space key + next number, never the ticket count", () => {
    const { db, agent } = world();
    assert.equal(createTicket(db, agent, { space: "NV", title: "One" }).key, "NV-1");
    db.run("UPDATE spaces SET last_number = 5 WHERE key = 'NV'");
    assert.equal(createTicket(db, agent, { space: "nv", title: "Two" }).key, "NV-6");
    assert.equal(createTicket(db, agent, { space: "LAB", title: "Lab" }).key, "LAB-1");
  });

  it("finds tickets by identifier whatever the case", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One" });
    assert.equal(getTicket(db, agent, "NV-1").title, "One");
    assert.throws(() => getTicket(db, agent, "NV-2"), code("not_found"));
  });
});

describe("state dates", () => {
  const none = { started_at: null, completed_at: null, canceled_at: null };
  it("in_progress dates the start only if empty", () => {
    assert.deepEqual(stateDates("in_progress", none, 10), {
      started_at: 10,
      completed_at: null,
      canceled_at: null,
    });
    assert.equal(stateDates("in_progress", { ...none, started_at: 5 }, 10).started_at, 5);
  });
  it("done dates the end, canceled and duplicate date the cancellation", () => {
    assert.equal(stateDates("done", none, 10).completed_at, 10);
    assert.equal(stateDates("canceled", none, 10).canceled_at, 10);
    assert.equal(stateDates("duplicate", none, 10).canceled_at, 10);
  });
  it("going back clears the dates that became false", () => {
    const done = { started_at: 1, completed_at: 2, canceled_at: null };
    assert.deepEqual(stateDates("todo", done, 10), none);
    assert.deepEqual(stateDates("in_progress", done, 10), {
      started_at: 1,
      completed_at: null,
      canceled_at: null,
    });
    assert.deepEqual(stateDates("canceled", done, 10), {
      started_at: 1,
      completed_at: null,
      canceled_at: 10,
    });
  });
  it("applies on update", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One" });
    const t = updateTicket(db, agent, "NV-1", { state: "in_progress" });
    assert.ok(t.startedAt);
    const d = updateTicket(db, agent, "NV-1", { state: "done" });
    assert.ok(d.completedAt);
    assert.equal(d.startedAt, t.startedAt);
    const back = updateTicket(db, agent, "NV-1", { state: "backlog" });
    assert.equal(back.startedAt, null);
    assert.equal(back.completedAt, null);
  });
});

describe("updateTicket", () => {
  it("changes only the given fields and logs each change", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One", description: "Body", priority: "low" });
    const t = updateTicket(db, agent, "NV-1", {
      title: "Uno",
      priority: "high",
      addLabels: ["bug"],
    });
    assert.equal(t.title, "Uno");
    assert.equal(t.description, "Body");
    assert.equal(t.priority, "high");
    assert.deepEqual(t.labels, ["Bug"]);
    const kinds = listActivity(db, agent, { ticket: "NV-1" }).items.map((a) => a.kind);
    assert.deepEqual(kinds.sort(), ["created", "label_added", "priority", "title"]);
    const title = listActivity(db, agent, { ticket: "NV-1" }).items.find((a) => a.kind === "title");
    assert.equal(title?.old, "One");
    assert.equal(title?.new, "Uno");
    assert.equal(title?.actorLabel, "Run NV-1");
  });

  it("writes nothing when values do not change", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One" });
    const before = getTicket(db, agent, "NV-1").updatedAt;
    updateTicket(db, agent, "NV-1", { title: "One", state: "backlog" });
    assert.equal(getTicket(db, agent, "NV-1").updatedAt, before);
    assert.equal(listActivity(db, agent, { ticket: "NV-1" }).items.length, 1);
  });

  it("refuses an empty patch and unknown fields", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One" });
    assert.throws(() => updateTicket(db, agent, "NV-1", {}), code("invalid"));
    assert.throws(
      () => updateTicket(db, agent, "NV-1", { colour: "red" } as never),
      code("invalid"),
    );
  });

  it("is all or nothing: a bad label leaves the title unchanged", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "One" });
    assert.throws(
      () => updateTicket(db, agent, "NV-1", { title: "Two", addLabels: ["Nope"] }),
      /known labels: Bug/,
    );
    assert.equal(getTicket(db, agent, "NV-1").title, "One");
    assert.equal(listActivity(db, agent, { ticket: "NV-1" }).items.length, 1);
  });

  it("drops the milestone when the project changes", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "NV", name: "Alpha" });
    createProject(db, agent, { space: "NV", name: "Beta" });
    const m = createMilestone(db, agent, "P-NV-1", { name: "M1" }).milestones[0];
    assert.ok(m);
    createTicket(db, agent, { space: "NV", title: "One", project: "P-NV-1", milestone: m.id });
    const t = updateTicket(db, agent, "NV-1", { project: "p-nv-2" });
    assert.equal(t.project?.key, "P-NV-2");
    assert.equal(t.milestone, null);
    assert.throws(() => updateTicket(db, agent, "NV-1", { milestone: m.id }), code("invalid"));
  });

  it("refuses a project that does not cover the ticket's space", () => {
    const { db, agent } = world();
    createProject(db, agent, { space: "LAB", name: "Lab only" });
    createTicket(db, agent, { space: "NV", title: "One" });
    assert.throws(
      () => updateTicket(db, agent, "NV-1", { project: "P-LAB-1" }),
      /does not cover space NV/,
    );
  });

  it("refuses parent cycles", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "A" });
    createTicket(db, agent, { space: "NV", title: "B", parent: "NV-1" });
    createTicket(db, agent, { space: "NV", title: "C", parent: "NV-2" });
    assert.throws(() => updateTicket(db, agent, "NV-1", { parent: "NV-3" }), /own ancestor/);
    assert.throws(() => updateTicket(db, agent, "NV-1", { parent: "NV-1" }), /own ancestor/);
    assert.deepEqual(
      getTicket(db, agent, "NV-1").children.map((c) => c.key),
      ["NV-2"],
    );
  });

  it("assigns active actors only", () => {
    const { db, agent, owner } = world();
    createTicket(db, agent, { space: "NV", title: "A" });
    assert.equal(
      updateTicket(db, agent, "NV-1", { assignee: owner.id }).assignee?.name,
      "Nova Owner",
    );
    disableActor(db, agent.id);
    assert.throws(() => updateTicket(db, owner, "NV-1", { assignee: agent.id }), /disabled/);
  });

  it("archives and unarchives", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "A" });
    assert.ok(updateTicket(db, agent, "NV-1", { archived: true }).archivedAt);
    assert.equal(listTickets(db, agent).items.length, 0);
    assert.equal(listTickets(db, agent, { includeArchived: true }).items.length, 1);
  });
});

describe("createTickets (bulk)", () => {
  it("creates tickets with parents and links between them", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "Existing" });
    const r = createTickets(db, agent, {
      tickets: [
        { ref: "epic", space: "NV", title: "Epic" },
        {
          ref: "a",
          space: "NV",
          title: "A",
          parent: "epic",
          links: [{ kind: "blocks", target: "b" }],
        },
        {
          ref: "b",
          space: "NV",
          title: "B",
          parent: "epic",
          links: [{ kind: "related", target: "nv-1" }],
        },
      ],
    });
    assert.deepEqual(r.keys, ["NV-2", "NV-3", "NV-4"]);
    assert.deepEqual(r.refs, { epic: "NV-2", a: "NV-3", b: "NV-4" });
    const b = getTicket(db, agent, "NV-4");
    assert.equal(b.parent?.key, "NV-2");
    assert.deepEqual(
      b.links.map((l) => [l.kind, l.ticket.key]),
      [
        ["blocked_by", "NV-3"],
        ["related", "NV-1"],
      ],
    );
  });

  it("writes nothing when one item fails", () => {
    const { db, agent } = world();
    assert.throws(
      () =>
        createTickets(db, agent, {
          tickets: [
            { ref: "a", space: "NV", title: "A" },
            { space: "NV", title: "B", links: [{ kind: "blocks", target: "missing" }] },
          ],
        }),
      /neither a ref/,
    );
    assert.equal(listTickets(db, agent).items.length, 0);
    assert.equal(
      db.get<{ n: number }>("SELECT last_number AS n FROM spaces WHERE key = 'NV'")?.n,
      0,
    );
  });

  it("refuses duplicate refs", () => {
    const { db, agent } = world();
    assert.throws(
      () =>
        createTickets(db, agent, {
          tickets: [
            { ref: "a", space: "NV", title: "A" },
            { ref: "a", space: "NV", title: "B" },
          ],
        }),
      /used twice/,
    );
  });
});

describe("listTickets", () => {
  function seed() {
    const w = world();
    const { db, agent } = w;
    createProject(db, agent, { space: "NV", name: "Alpha", otherSpaces: ["LAB"] });
    for (let i = 1; i <= 30; i++)
      createTicket(db, agent, {
        space: i % 3 === 0 ? "LAB" : "NV",
        title: `Ticket ${i} ${i % 2 ? "odd" : "even"}`,
        state: i % 5 === 0 ? "done" : "backlog",
        priority: i % 4 === 0 ? "urgent" : "low",
        labels: i % 2 ? ["Bug"] : [],
        project: i <= 10 ? "P-NV-1" : undefined,
      });
    return w;
  }

  it("filters by space, state group, label, project, priority, text and parent", () => {
    const { db, agent } = seed();
    assert.equal(listTickets(db, agent, { space: ["LAB"], limit: 200 }).items.length, 10);
    assert.equal(listTickets(db, agent, { state: "open", limit: 200 }).items.length, 24);
    assert.equal(listTickets(db, agent, { state: ["done"], limit: 200 }).items.length, 6);
    assert.equal(listTickets(db, agent, { label: ["bug"], limit: 200 }).items.length, 15);
    assert.equal(listTickets(db, agent, { project: "P-NV-1", limit: 200 }).items.length, 10);
    assert.equal(listTickets(db, agent, { priority: ["urgent"], limit: 200 }).items.length, 7);
    assert.equal(listTickets(db, agent, { text: "even", limit: 200 }).items.length, 15);
    assert.equal(listTickets(db, agent, { parent: "none", limit: 200 }).items.length, 30);
    assert.throws(() => listTickets(db, agent, { label: ["Nope"] }), code("invalid"));
    assert.throws(() => listTickets(db, agent, { project: "P-NV-9" }), code("not_found"));
  });

  it("pages with a cursor, every row once, for each sort", () => {
    const { db, agent } = seed();
    for (const sort of ["updated", "created", "priority", "number"] as const)
      for (const order of ["asc", "desc"] as const) {
        const seen: string[] = [];
        let cursor: string | undefined;
        do {
          const page = listTickets(db, agent, { sort, order, limit: 7, cursor });
          seen.push(...page.items.map((t) => t.key));
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        assert.equal(seen.length, 30, `${sort} ${order}`);
        assert.equal(new Set(seen).size, 30, `${sort} ${order}`);
      }
    assert.throws(() => listTickets(db, agent, { cursor: "garbage" }), code("invalid"));
  });

  it("returns compact rows", () => {
    const { db, agent } = seed();
    const row = listTickets(db, agent, { sort: "number", order: "asc", limit: 1 }).items[0];
    assert.deepEqual(Object.keys(row ?? {}).sort(), [
      "assignee",
      "key",
      "labels",
      "milestone",
      "parent",
      "priority",
      "project",
      "state",
      "title",
      "updatedAt",
    ]);
  });

  it("uses a fixed number of queries, whatever the page size", () => {
    const { db, agent } = seed();
    const small = countQueries(db, () => listTickets(db, agent, { limit: 2 }));
    const big = countQueries(db, () => listTickets(db, agent, { limit: 200 }));
    assert.equal(small, 1);
    assert.equal(big, 1);
  });
});

describe("getTicket", () => {
  it("reads everything in 7 queries", () => {
    const { db, agent } = world();
    createTicket(db, agent, { space: "NV", title: "A", labels: ["Bug", "Chore"] });
    createTicket(db, agent, { space: "NV", title: "B", parent: "NV-1" });
    createTicket(db, agent, { space: "NV", title: "C" });
    addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-3" });
    const n = countQueries(db, () => getTicket(db, agent, "NV-1"));
    assert.equal(n, 7);
    const t = getTicket(db, agent, "NV-1");
    assert.deepEqual(t.labels, ["Bug", "Chore"]);
    assert.equal(t.children[0]?.key, "NV-2");
    assert.equal(t.links[0]?.kind, "blocks");
    assert.equal(t.createdBy.name, "Nova Agent");
  });
});
