// Every refusal: read-only actor, space outside the actor's scope, side doors leaking other spaces.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import { contentHash } from "../import/linear.ts";
import { world } from "../test/helpers.ts";
import { listActivity } from "./activity.ts";
import { addAttachment, removeAttachment } from "./attachments.ts";
import { logActivity } from "./base.ts";
import { addComment, editComment } from "./comments.ts";
import { CoreError, unauthorized } from "./errors.ts";
import * as core from "./index.ts";
import { createLabel, deleteLabel, updateLabel } from "./labels.ts";
import { addLink, removeLink } from "./links.ts";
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
import { answerRequest, askOwner, listRequests, withdrawRequest } from "./requests.ts";
import { searchTickets } from "./search.ts";
import { createSpace, listSpaces } from "./spaces.ts";
import { createTicket, createTickets, getTicket, listTickets, updateTicket } from "./tickets.ts";

const code = (c: CoreError["code"]) => (e: unknown) => e instanceof CoreError && e.code === c;

/** NV-1 (secret word "alpha"), LAB-1 (word "lab"), NV-1 blocks LAB-1, LAB-2 child of NV-1. */
function mixed() {
  const w = world();
  const { db, agent } = w;
  createTicket(db, agent, { space: "NV", title: "Nova ticket", description: "alpha" });
  createTicket(db, agent, { space: "LAB", title: "Lab secret", description: "lab words" });
  createTicket(db, agent, { space: "LAB", title: "Lab child", parent: "NV-1" });
  addLink(db, agent, "NV-1", { kind: "blocks", target: "LAB-1" });
  addComment(db, agent, { ticket: "LAB-1", body: "lab comment" });
  askOwner(db, agent, { ticket: "LAB-1", question: "Lab question?" });
  return w;
}

describe("read-only actor", () => {
  it("reads but cannot write anything", () => {
    const { db, reader } = mixed();
    assert.equal(getTicket(db, reader, "NV-1").title, "Nova ticket");
    const refused = [
      () => createTicket(db, reader, { space: "NV", title: "x" }),
      () => createTickets(db, reader, { tickets: [{ space: "NV", title: "x" }] }),
      () => updateTicket(db, reader, "NV-1", { title: "x" }),
      () => addLink(db, reader, "NV-1", { kind: "related", target: "LAB-2" }),
      () => addComment(db, reader, { ticket: "NV-1", body: "x" }),
      () => addAttachment(db, reader, "NV-1", { title: "x", url: "https://example.com" }),
      () => askOwner(db, reader, { ticket: "NV-1", question: "x" }),
      () => createProject(db, reader, { space: "NV", name: "x" }),
      () => createSpace(db, reader, { key: "ZZ", name: "x" }),
    ];
    for (const f of refused) assert.throws(f, code("forbidden"));
  });
});

describe("actor restricted to NV", () => {
  it("does not see LAB tickets, which read as not found", () => {
    const { db, nvOnly } = mixed();
    assert.throws(() => getTicket(db, nvOnly, "LAB-1"), code("not_found"));
    assert.throws(() => updateTicket(db, nvOnly, "LAB-1", { title: "x" }), code("not_found"));
    assert.throws(() => addComment(db, nvOnly, { ticket: "LAB-1", body: "x" }), code("not_found"));
    assert.throws(
      () => addLink(db, nvOnly, "NV-1", { kind: "related", target: "LAB-2" }),
      code("not_found"),
    );
    assert.throws(() => updateTicket(db, nvOnly, "NV-1", { parent: "LAB-2" }), code("not_found"));
    assert.deepEqual(
      listSpaces(db, nvOnly).map((s) => s.key),
      ["NV"],
    );
  });

  it("cannot create in LAB", () => {
    const { db, nvOnly } = mixed();
    assert.throws(() => createTicket(db, nvOnly, { space: "LAB", title: "x" }), code("not_found"));
    assert.throws(() => createProject(db, nvOnly, { space: "LAB", name: "x" }), code("not_found"));
  });

  it("gets no LAB data through lists, search, activity, requests or overview", () => {
    const { db, agent, nvOnly } = mixed();
    assert.deepEqual(
      listTickets(db, nvOnly).items.map((t) => t.key),
      ["NV-1"],
    );
    assert.deepEqual(searchTickets(db, nvOnly, { q: "lab" }), []);
    assert.deepEqual(searchTickets(db, nvOnly, { q: "LAB-1" }), []);
    assert.equal(listRequests(db, nvOnly).length, 0);
    // A request carries its ticket's title: only the titles of visible tickets come out.
    askOwner(db, agent, { ticket: "NV-1", question: "Nova question?" });
    assert.deepEqual(
      listRequests(db, nvOnly).map((r) => [r.ticket, r.ticketTitle]),
      [["NV-1", "Nova ticket"]],
    );
    const activity = listActivity(db, nvOnly, { limit: 200 }).items;
    assert.ok(activity.every((a) => a.ticket === null || a.ticket.startsWith("NV-")));
    const o = getOverview(db, nvOnly);
    assert.deepEqual(
      o.counts.map((c) => c.space),
      ["NV"],
    );
    assert.equal(o.openRequests.count, 1);
    assert.deepEqual(
      o.openRequests.latest.map((r) => r.ticketTitle),
      ["Nova ticket"],
    );
    assert.ok(o.agentActivity.every((a) => a.ticket === null || a.ticket.startsWith("NV-")));
  });

  it("sees no LAB link, child or parent on an NV ticket", () => {
    const { db, nvOnly, agent } = mixed();
    const t = getTicket(db, nvOnly, "NV-1");
    assert.deepEqual(t.links, []);
    assert.deepEqual(t.children, []);
    createTicket(db, agent, { space: "LAB", title: "Lab parent" });
    updateTicket(db, agent, "NV-1", { parent: "LAB-3" });
    assert.equal(getTicket(db, nvOnly, "NV-1").parent, null);
    assert.equal(listTickets(db, nvOnly).items[0]?.parent, null);
  });

  it("cannot remove a link to a LAB ticket by its id", () => {
    const { db, nvOnly, agent } = mixed();
    const link = getTicket(db, agent, "NV-1").links[0];
    assert.ok(link);
    assert.throws(() => removeLink(db, nvOnly, "NV-1", link.id), code("not_found"));
    assert.equal(getTicket(db, agent, "NV-1").links.length, 1);
  });

  it("sees projects covering NV and keeps their LAB coverage when editing spaces", () => {
    const { db, nvOnly, agent } = mixed();
    createProject(db, agent, { space: "NV", name: "Shared", otherSpaces: ["LAB"] });
    createProject(db, agent, { space: "LAB", name: "Lab only" });
    assert.deepEqual(
      listProjects(db, nvOnly).map((p) => p.key),
      ["P-NV-1"],
    );
    assert.throws(() => getProject(db, nvOnly, "P-LAB-2"), code("not_found"));
    updateProject(db, nvOnly, "P-NV-1", { otherSpaces: [] });
    assert.deepEqual(getProject(db, agent, "P-NV-1").spaces, ["NV", "LAB"]);
    assert.throws(
      () => updateProject(db, nvOnly, "P-NV-1", { otherSpaces: ["LAB"] }),
      code("not_found"),
    );
  });

  it("reads no LAB key in NV activity, nor a row that says only that something is hidden", () => {
    const { db, nvOnly, agent } = mixed();
    const read = (actor: Actor) =>
      listActivity(db, actor, { limit: 200 }).items.filter((a) => a.ticket !== "LAB-1");
    createTicket(db, agent, { space: "NV", title: "Nova parent" });
    createProject(db, agent, { space: "NV", name: "Shared" });
    createProject(db, agent, { space: "LAB", name: "Hidden" });
    createProject(db, agent, { space: "LAB", name: "Hidden too" });
    for (const otherSpaces of [["NV"], []])
      for (const key of ["P-LAB-2", "P-LAB-3"]) {
        updateProject(db, agent, key, { otherSpaces });
        if (otherSpaces.length) updateTicket(db, agent, "NV-1", { project: key });
      }
    updateTicket(db, agent, "NV-1", { project: null });
    updateTicket(db, agent, "NV-1", { parent: "LAB-1" });
    updateTicket(db, agent, "NV-1", { parent: null });
    updateProject(db, agent, "P-NV-1", { otherSpaces: ["LAB"] });
    addLink(db, agent, "NV-1", { kind: "related", target: "LAB-2" });
    removeLink(db, agent, "NV-1", getTicket(db, agent, "NV-1").links[0]?.id ?? 0);
    const kinds = (actor: Actor) => read(actor).map((a) => `${a.kind} ${a.old} ${a.new}`);
    const quiet = kinds(nvOnly);
    assert.deepEqual(quiet, [
      "project_created null Shared",
      "created null backlog",
      "created null backlog",
    ]);
    for (const seen of [
      "project null P-LAB-2",
      "project P-LAB-2 P-LAB-3",
      "project P-LAB-3 null",
      "parent null LAB-1",
      "parent LAB-1 null",
      "project_updated spaces none spaces LAB",
      "link_added null related LAB-2",
      "link_added null blocks LAB-1",
      "link_removed blocks LAB-1 null",
    ])
      assert.ok(kinds(agent).includes(seen), seen);

    // What changes for the actor stays, without the hidden half.
    createSpace(db, agent, { key: "ZZ", name: "Nova Z" });
    const both: Actor = { ...nvOnly, spaces: ["NV", "ZZ"] };
    updateProject(db, agent, "P-NV-1", { otherSpaces: ["LAB", "ZZ"] });
    updateTicket(db, agent, "NV-1", { parent: "LAB-1" });
    updateTicket(db, agent, "NV-1", { parent: "NV-2" });
    updateTicket(db, agent, "NV-1", { project: "P-NV-1", description: "beta" });
    addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-2" });
    assert.deepEqual(kinds(both).slice(0, -quiet.length), [
      "link_added null blocked_by NV-1",
      "link_added null blocks NV-2",
      "project null P-NV-1",
      "description null null",
      "parent null NV-2",
      "project_updated spaces none spaces ZZ",
    ]);
  });

  it("changes nothing when it clears a project, milestone or parent it cannot see", () => {
    const { db, nvOnly, agent } = mixed();
    createProject(db, agent, { space: "LAB", name: "Left", otherSpaces: ["NV"] });
    const milestone = createMilestone(db, agent, "P-LAB-1", { name: "M" }).milestones[0]?.id;
    updateTicket(db, agent, "NV-1", { project: "P-LAB-1", milestone, parent: "LAB-1" });
    updateProject(db, agent, "P-LAB-1", { otherSpaces: [] });
    createProject(db, agent, { space: "NV", name: "Seen" });
    const before = contentHash(db);
    const patches = [{ project: null }, { milestone: null }, { parent: null }];
    for (const patch of [...patches, Object.assign({}, ...patches)])
      updateTicket(db, nvOnly, "NV-1", patch);
    assert.equal(contentHash(db), before);
    // It still moves the ticket to a project and a parent of its own, and clears those.
    createTicket(db, agent, { space: "NV", title: "Nova parent" });
    const moved = updateTicket(db, nvOnly, "NV-1", { project: "P-NV-2", parent: "NV-2" });
    assert.deepEqual([moved.project?.key, moved.parent?.key], ["P-NV-2", "NV-2"]);
    assert.equal(getTicket(db, agent, "NV-1").milestone, null);
    const cleared = updateTicket(db, nvOnly, "NV-1", { project: null, parent: null });
    assert.deepEqual([cleared.project, cleared.parent], [null, null]);
    assert.equal(getTicket(db, agent, "NV-1").project, null);
  });

  it("lists a ticket under a hidden parent among those without parent, as it reads", () => {
    const { db, nvOnly, agent } = mixed();
    createTicket(db, agent, { space: "NV", title: "Nova child", parent: "NV-1" });
    updateTicket(db, agent, "NV-1", { parent: "LAB-1" });
    const top = (actor: Actor) =>
      listTickets(db, actor, { parent: "none", sort: "number" }).items.map((t) => t.key);
    assert.deepEqual(top(nvOnly), ["NV-1"]);
    assert.deepEqual(top(agent), ["LAB-1"]);
  });

  it("finds tickets in an order that says nothing of the words of hidden ones", () => {
    // The usual relevance weighs a word by how many tickets hold it, hidden ones included.
    const order = (hidden: string, actor: "nvOnly" | "agent") => {
      const w = world();
      const { db, agent } = w;
      const nova = (title: string, description: string) =>
        createTicket(db, agent, { space: "NV", title, description });
      nova("One", "merger merger budget");
      nova("Two", "merger budget budget");
      nova("Merger and budget", "words of the title first");
      for (let n = 0; n < 12; n++)
        createTicket(db, agent, { space: "LAB", title: `Lab ${n}`, description: hidden });
      return searchTickets(db, w[actor], { q: "merger budget", space: ["NV"] }).map((h) => h.key);
    };
    assert.deepEqual(order("merger", "nvOnly"), order("budget", "nvOnly"));
    assert.equal(order("merger", "nvOnly")[0], "NV-3");
    assert.notDeepEqual(order("merger", "agent"), order("budget", "agent"));
  });

  it("filters projects by a hidden space as by one that does not exist", () => {
    const { db, nvOnly, agent } = mixed();
    createProject(db, agent, { space: "LAB", name: "Shared", otherSpaces: ["NV"] });
    const keys = (actor: Actor, space?: string[]) =>
      listProjects(db, actor, space && { space }).map((p) => p.key);
    assert.deepEqual(keys(nvOnly), ["P-LAB-1"]);
    assert.deepEqual(keys(nvOnly, ["NV"]), ["P-LAB-1"]);
    assert.deepEqual(keys(nvOnly, ["LAB"]), keys(nvOnly, ["ZZ"]));
    assert.deepEqual(keys(agent, ["LAB"]), ["P-LAB-1"]);
  });

  it("still reads the names of the projects and milestones it sees, in tickets and activity", () => {
    const { db, nvOnly, agent } = mixed();
    // Seen through its main space, then through a space it also covers.
    createProject(db, agent, { space: "NV", name: "Own" });
    createProject(db, agent, { space: "LAB", name: "Shared", otherSpaces: ["NV"] });
    const [own, shared] = ["P-NV-1", "P-LAB-2"].map(
      (key) => createMilestone(db, agent, key, { name: `${key} first` }).milestones[0]?.id,
    );
    updateTicket(db, agent, "NV-1", { project: "P-NV-1", milestone: own });
    updateTicket(db, agent, "NV-1", { project: "P-LAB-2", milestone: shared });
    assert.equal(getTicket(db, nvOnly, "NV-1").project?.name, "Shared");
    assert.equal(getTicket(db, nvOnly, "NV-1").milestone?.name, "P-LAB-2 first");
    assert.equal(listTickets(db, nvOnly).items[0]?.project, "P-LAB-2");
    const changes = listActivity(db, nvOnly, { ticket: "NV-1" })
      .items.filter((a) => a.kind === "project" || a.kind === "milestone")
      .map((a) => [a.old, a.new]);
    assert.deepEqual(changes, [
      [null, "P-LAB-2 first"],
      ["P-NV-1 first", null],
      ["P-NV-1", "P-LAB-2"],
      [null, "P-NV-1 first"],
      [null, "P-NV-1"],
    ]);
  });

  it("reads no milestone name on an activity row that does not say its project", () => {
    const { db, nvOnly, agent } = mixed();
    logActivity(db, agent, { ticketId: 1, kind: "milestone", old: "Secret", new: "Secret too" });
    // From one project to another, both with a milestone of this name.
    logActivity(db, agent, { ticketId: 1, kind: "milestone", old: "Secret", new: "Secret" });
    assert.doesNotMatch(JSON.stringify(listActivity(db, nvOnly)), /Secret|milestone/);
    assert.equal(listActivity(db, agent, { ticket: "NV-1" }).items[0]?.old, "Secret");
  });

  it("deletes a milestone of its project for every ticket, and learns nothing of the hidden ones", () => {
    const { db, nvOnly, agent } = mixed();
    createProject(db, agent, { space: "NV", name: "Shared", otherSpaces: ["LAB"] });
    const milestone = createMilestone(db, agent, "P-NV-1", { name: "First" }).milestones[0]?.id;
    assert.ok(milestone);
    updateTicket(db, agent, "NV-1", { project: "P-NV-1", milestone });
    updateTicket(db, agent, "LAB-1", { project: "P-NV-1", milestone });
    const answer = deleteMilestone(db, nvOnly, milestone);
    assert.doesNotMatch(JSON.stringify(answer), /LAB/);
    assert.deepEqual(answer.progress, { done: 0, total: 1 });
    for (const key of ["NV-1", "LAB-1"]) {
      const t = getTicket(db, agent, key);
      assert.deepEqual([t.project?.key, t.milestone], ["P-NV-1", null], key);
      const [row] = listActivity(db, agent, { ticket: key }).items;
      assert.deepEqual([row?.kind, row?.old, row?.actor.id], ["milestone", "First", nvOnly.id]);
    }
    assert.equal(listActivity(db, nvOnly, { ticket: "NV-1" }).items[0]?.old, "First");
    // The other way round: seeing a project is not enough, changing it takes its main space.
    createProject(db, agent, { space: "LAB", name: "Theirs", otherSpaces: ["NV"] });
    const theirs = createMilestone(db, agent, "P-LAB-2", { name: "First" }).milestones[0]?.id;
    assert.throws(() => deleteMilestone(db, nvOnly, theirs ?? 0), code("forbidden"));
  });

  it("counts only NV tickets in the progress of a project covering LAB", () => {
    const { db, nvOnly, agent } = mixed();
    createProject(db, agent, { space: "NV", name: "Shared", otherSpaces: ["LAB"] });
    const milestone = createMilestone(db, agent, "P-NV-1", { name: "First" }).milestones[0]?.id;
    createTicket(db, agent, { space: "NV", title: "Nova work", project: "P-NV-1", milestone });
    createTicket(db, agent, {
      space: "LAB",
      title: "Lab work",
      project: "P-NV-1",
      milestone,
      state: "done",
    });
    const mine = getProject(db, nvOnly, "P-NV-1");
    assert.deepEqual(mine.spaces, ["NV"]);
    assert.deepEqual(mine.progress, { done: 0, total: 1 });
    assert.deepEqual(mine.milestones[0]?.progress, { done: 0, total: 1 });
    assert.deepEqual(listProjects(db, nvOnly)[0]?.progress, { done: 0, total: 1 });
    const full = getProject(db, agent, "P-NV-1");
    assert.deepEqual(full.spaces, ["NV", "LAB"]);
    assert.deepEqual(full.progress, { done: 1, total: 2 });
    assert.deepEqual(full.milestones[0]?.progress, { done: 1, total: 2 });
  });
});

describe("an actor whose credential no longer stands", () => {
  /** One call per function that writes, on the things `mixed` and the test below put on NV-1. */
  const writes: Record<string, (db: Db, actor: Actor) => unknown> = {
    createSpace: (db, a) => createSpace(db, a, { key: "QA", name: "x" }),
    createLabel: (db, a) => createLabel(db, a, { name: "x", color: "#000000" }),
    updateLabel: (db, a) => updateLabel(db, a, "Bug", { description: "x" }),
    deleteLabel: (db, a) => deleteLabel(db, a, "Bug"),
    createTicket: (db, a) => createTicket(db, a, { space: "NV", title: "x" }),
    createTickets: (db, a) => createTickets(db, a, { tickets: [{ space: "NV", title: "x" }] }),
    updateTicket: (db, a) => updateTicket(db, a, "NV-1", { title: "x" }),
    addLink: (db, a) => addLink(db, a, "NV-1", { kind: "related", target: "LAB-2" }),
    removeLink: (db, a) => removeLink(db, a, "NV-1", 1),
    addAttachment: (db, a) => addAttachment(db, a, "NV-1", { title: "x", url: "https://x.test" }),
    removeAttachment: (db, a) => removeAttachment(db, a, "NV-1", 1),
    addComment: (db, a) => addComment(db, a, { ticket: "NV-1", body: "x" }),
    editComment: (db, a) => editComment(db, a, 2, { body: "x" }),
    createProject: (db, a) => createProject(db, a, { space: "NV", name: "x" }),
    updateProject: (db, a) => updateProject(db, a, "P-NV-1", { name: "x" }),
    createMilestone: (db, a) => createMilestone(db, a, "P-NV-1", { name: "x" }),
    updateMilestone: (db, a) => updateMilestone(db, a, 1, { name: "x" }),
    deleteMilestone: (db, a) => deleteMilestone(db, a, 1),
    askOwner: (db, a) => askOwner(db, a, { ticket: "NV-1", question: "x?" }),
    answerRequest: (db, a) => answerRequest(db, a, 1, { text: "x" }),
    withdrawRequest: (db, a) => withdrawRequest(db, a, 1),
  };

  for (const [name, write] of Object.entries(writes))
    it(`${name} writes nothing`, () => {
      const { db, owner, agent } = mixed();
      addAttachment(db, agent, "NV-1", { title: "File", url: "https://nova.test/file" });
      addComment(db, owner, { ticket: "NV-1", body: "Said" });
      createProject(db, agent, { space: "NV", name: "Project" });
      createMilestone(db, agent, "P-NV-1", { name: "First" });
      const recheck = () => {
        throw unauthorized("revoked");
      };
      const before = contentHash(db);
      assert.throws(() => write(db, { ...owner, recheck }), code("unauthorized"));
      assert.equal(contentHash(db), before);
      write(db, owner);
      assert.notEqual(contentHash(db), before, "this call writes nothing anyway");
    });

  it("the list above misses no function that writes", () => {
    // The access layer creates actors and decides who may; insertLink runs inside these writes.
    const others = new Set(["createActor", "disableActor", "insertLink"]);
    const reads = /^(get|list|search|find|to[A-Z]|ftsQuery|normaliseLink|.*Dates$)/;
    const functions = Object.entries(core).filter(
      ([name, f]) => typeof f === "function" && /^[a-z]/.test(name),
    );
    assert.deepEqual(
      functions
        .map(([name]) => name)
        .filter((n) => !reads.test(n) && !others.has(n) && !(n in writes)),
      [],
    );
  });
});
