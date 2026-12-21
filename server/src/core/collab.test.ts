// Links, comments, attachments, labels, requests to the owner.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { world } from "../test/helpers.ts";
import { listActivity } from "./activity.ts";
import { addAttachment, removeAttachment } from "./attachments.ts";
import { addComment, editComment } from "./comments.ts";
import { CoreError } from "./errors.ts";
import { createLabel, deleteLabel, listLabels, updateLabel } from "./labels.ts";
import { addLink, removeLink } from "./links.ts";
import { createProject, getProject } from "./projects.ts";
import { answerRequest, askOwner, listRequests, withdrawRequest } from "./requests.ts";
import { searchTickets } from "./search.ts";
import { createTicket, getTicket, updateTicket } from "./tickets.ts";

const code = (c: CoreError["code"]) => (e: unknown) => e instanceof CoreError && e.code === c;

function three() {
  const w = world();
  for (const title of ["A", "B", "C"]) createTicket(w.db, w.agent, { space: "NV", title });
  return w;
}

describe("links", () => {
  it("stores one row per link and reads it from both sides", () => {
    const { db, agent } = three();
    createTicket(db, agent, { space: "NV", title: "D" });
    addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-2" });
    addLink(db, agent, "NV-3", { kind: "blocked_by", target: "NV-1" });
    addLink(db, agent, "NV-2", { kind: "duplicate_of", target: "NV-3" });
    addLink(db, agent, "NV-4", { kind: "related", target: "NV-2" });
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM ticket_links")?.n, 4);
    const side = (k: string) =>
      getTicket(db, agent, k).links.map((l) => `${l.kind} ${l.ticket.key}`);
    assert.deepEqual(side("NV-1"), ["blocks NV-2", "blocks NV-3"]);
    assert.deepEqual(side("NV-2"), ["blocked_by NV-1", "duplicate_of NV-3", "related NV-4"]);
    assert.deepEqual(side("NV-3"), ["blocked_by NV-1", "duplicated_by NV-2"]);
    assert.deepEqual(side("NV-4"), ["related NV-2"]);
  });

  it("refuses self links, repeated links and contradictory pairs", () => {
    const { db, agent } = three();
    assert.throws(
      () => addLink(db, agent, "NV-1", { kind: "related", target: "NV-1" }),
      code("invalid"),
    );
    addLink(db, agent, "NV-1", { kind: "related", target: "NV-2" });
    assert.throws(
      () => addLink(db, agent, "NV-2", { kind: "related", target: "NV-1" }),
      code("conflict"),
    );
    addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-3" });
    assert.throws(
      () => addLink(db, agent, "NV-3", { kind: "blocks", target: "NV-1" }),
      /already blocks/,
    );
    assert.throws(
      () => addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-9" }),
      code("not_found"),
    );
  });

  it("logs on both tickets and removes by id", () => {
    const { db, agent } = three();
    const link = addLink(db, agent, "NV-1", { kind: "blocks", target: "NV-2" });
    const last = (k: string) => listActivity(db, agent, { ticket: k, limit: 1 }).items[0];
    assert.equal(last("NV-2")?.new, "blocked_by NV-1");
    removeLink(db, agent, "NV-2", link.id);
    assert.equal(last("NV-1")?.old, "blocks NV-2");
    assert.equal(getTicket(db, agent, "NV-1").links.length, 0);
    assert.throws(() => removeLink(db, agent, "NV-3", link.id), code("not_found"));
  });
});

describe("comments and attachments", () => {
  it("comments a ticket or a project, and only the author edits", () => {
    const { db, agent, owner } = three();
    const c = addComment(db, agent, { ticket: "NV-1", body: "Looks **good**" });
    assert.equal(c.authorLabel, "Run NV-1");
    createProject(db, owner, { space: "NV", name: "Alpha" });
    addComment(db, owner, { project: "P-NV-1", body: "Project note" });
    assert.equal(getProject(db, owner, "P-NV-1").comments[0]?.body, "Project note");
    assert.throws(() => editComment(db, owner, c.id, { body: "Hijack" }), code("forbidden"));
    assert.equal(editComment(db, agent, c.id, { body: "Edited" }).body, "Edited");
    assert.throws(
      () => addComment(db, agent, { ticket: "NV-1", project: "P-NV-1", body: "x" } as never),
      code("invalid"),
    );
    assert.throws(() => addComment(db, agent, { ticket: "NV-1", body: "   " }), code("invalid"));
  });

  it("keeps the search index in step with comments", () => {
    const { db, agent } = three();
    const c = addComment(db, agent, { ticket: "NV-2", body: "zeppelin" });
    assert.deepEqual(
      searchTickets(db, agent, { q: "zeppelin" }).map((h) => h.key),
      ["NV-2"],
    );
    editComment(db, agent, c.id, { body: "submarine" });
    assert.equal(searchTickets(db, agent, { q: "zeppelin" }).length, 0);
    assert.equal(searchTickets(db, agent, { q: "submarine" }).length, 1);
  });

  it("attaches https links only", () => {
    const { db, agent } = three();
    assert.throws(
      () => addAttachment(db, agent, "NV-1", { title: "Video", url: "http://example.com/v" }),
      /https/,
    );
    assert.throws(
      () => addAttachment(db, agent, "NV-1", { title: "JS", url: "javascript:alert(1)" }),
      code("invalid"),
    );
    const a = addAttachment(db, agent, "NV-1", {
      title: "Video",
      subtitle: "Repro",
      url: "https://example.com/v",
    });
    assert.equal(getTicket(db, agent, "NV-1").attachments[0]?.url, "https://example.com/v");
    removeAttachment(db, agent, "NV-1", a.id);
    assert.equal(getTicket(db, agent, "NV-1").attachments.length, 0);
  });
});

describe("labels", () => {
  it("are unique whatever the case, renamed and deleted everywhere", () => {
    const { db, owner, agent } = three();
    assert.throws(
      () => createLabel(db, owner, { name: "bug", color: "#000000" }),
      code("conflict"),
    );
    assert.throws(() => createLabel(db, owner, { name: "X", color: "red" }), code("invalid"));
    updateTicket(db, agent, "NV-1", { addLabels: ["Bug"] });
    assert.equal(updateLabel(db, owner, "Bug", { name: "Defect" }).ticketCount, 1);
    assert.deepEqual(getTicket(db, agent, "NV-1").labels, ["Defect"]);
    deleteLabel(db, owner, "Defect");
    assert.deepEqual(getTicket(db, agent, "NV-1").labels, []);
    assert.deepEqual(
      listLabels(db, owner).map((l) => l.name),
      ["Chore", "Feature"],
    );
  });

  it("need a token allowed on every space", () => {
    const { db, nvOnly } = three();
    assert.throws(
      () => createLabel(db, nvOnly, { name: "Mine", color: "#000000" }),
      code("forbidden"),
    );
    assert.throws(() => deleteLabel(db, nvOnly, "Bug"), code("forbidden"));
  });
});

describe("requests to the owner", () => {
  it("are asked by an agent and answered by a human with a proposed choice", () => {
    const { db, agent, owner } = three();
    const r = askOwner(db, agent, {
      ticket: "nv-1",
      question: "Which one?",
      choices: ["Left", "Right"],
    });
    assert.equal(r.state, "open");
    assert.equal(r.askedLabel, "Run NV-1");
    assert.equal(listRequests(db, owner).length, 1);
    assert.throws(() => answerRequest(db, agent, r.id, { choice: "Left" }), code("forbidden"));
    assert.throws(
      () => answerRequest(db, owner, r.id, { choice: "Up" }),
      /must be one of "Left", "Right"/,
    );
    const a = answerRequest(db, owner, r.id, { choice: "Right", text: "Because" });
    assert.deepEqual(a.answer, { choice: "Right", text: "Because" });
    assert.equal(a.closedBy?.name, "Nova Owner");
    assert.throws(() => answerRequest(db, owner, r.id, { text: "Again" }), code("conflict"));
    assert.equal(listRequests(db, owner).length, 0);
    assert.equal(listRequests(db, owner, { state: "answered" }).length, 1);
    const kinds = listActivity(db, owner, { ticket: "NV-1" }).items.map((x) => x.kind);
    assert.ok(kinds.includes("request_opened") && kinds.includes("request_answered"));
  });

  it("take a free answer when there are no choices", () => {
    const { db, agent, owner } = three();
    const r = askOwner(db, agent, { ticket: "NV-1", question: "Name?" });
    assert.throws(() => answerRequest(db, owner, r.id, { choice: "A" }), /no choices/);
    assert.throws(() => answerRequest(db, owner, r.id, {}), code("invalid"));
    assert.equal(answerRequest(db, owner, r.id, { text: "Nova" }).answer?.text, "Nova");
    assert.throws(
      () => askOwner(db, agent, { ticket: "NV-1", question: "Q", choices: ["Only"] }),
      /at least 2/,
    );
  });

  it("filter by the actor who asked", () => {
    const { db, agent, owner, nvOnly } = three();
    askOwner(db, agent, { ticket: "NV-1", question: "Agent?" });
    askOwner(db, nvOnly, { ticket: "NV-2", question: "NV agent?" });
    assert.equal(listRequests(db, owner).length, 2);
    const mine = listRequests(db, owner, { askedBy: nvOnly.id });
    assert.deepEqual(
      mine.map((r) => r.question),
      ["NV agent?"],
    );
    assert.equal(listRequests(db, owner, { askedBy: owner.id }).length, 0);
  });

  it("are withdrawn by the asker or a human, not another agent", () => {
    const { db, agent, owner, nvOnly } = three();
    const r = askOwner(db, agent, { ticket: "NV-1", question: "Q?" });
    assert.throws(() => withdrawRequest(db, nvOnly, r.id), code("forbidden"));
    assert.equal(withdrawRequest(db, agent, r.id).state, "withdrawn");
    assert.throws(() => withdrawRequest(db, owner, r.id), code("conflict"));
    const r2 = askOwner(db, agent, { ticket: "NV-1", question: "Q2?" });
    assert.equal(withdrawRequest(db, owner, r2.id).state, "withdrawn");
  });
});
