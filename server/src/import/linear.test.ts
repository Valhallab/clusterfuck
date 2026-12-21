import assert from "node:assert/strict";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import type { Actor } from "../auth/actor.ts";
import { listActivity } from "../core/activity.ts";
import { addComment } from "../core/comments.ts";
import { getProject } from "../core/projects.ts";
import { answerRequest, listRequests } from "../core/requests.ts";
import { createTicket, getTicket, listTickets } from "../core/tickets.ts";
import { memoryDb } from "../test/helpers.ts";
import { novaExport, writeNovaExport } from "./fixture.ts";
import { contentHash, importLinear, readExport } from "./linear.ts";
import { rewriteText, splitAgentNotes } from "./text.ts";

const DIR = join(import.meta.dirname, "../../../.tmp/linear-export");
after(() => rmSync(DIR, { recursive: true, force: true }));

const all: Actor = {
  id: 0,
  kind: "human",
  name: "Reader",
  label: null,
  canWrite: true,
  spaces: "all",
};

const DECIDE = { decisionLabel: "To decide" };

function imported() {
  const db = memoryDb();
  const report = importLinear(db, readExport(writeNovaExport(DIR)), DECIDE);
  return { db, report };
}

describe("Linear import", () => {
  it("keeps identifiers, spaces, counters and states", () => {
    const { db, report } = imported();
    assert.equal(report.tickets.total, 6);
    assert.deepEqual(report.tickets.bySpace, {
      NV: { backlog: 2, in_review: 1, duplicate: 1, todo: 1 },
      LAB: { done: 1 },
    });
    assert.deepEqual(report.tickets.maxNumber, { NV: 7, LAB: 1 });
    assert.deepEqual(
      report.ignored.find((i) => i.what === "ticket NV-7"),
      { what: "ticket NV-7", reason: "deleted in Linear" },
    );
    // Numbers are never reused: NV-2 stays a hole, the trashed NV-7 too.
    const admin: Actor = { ...all, id: 1 };
    assert.equal(createTicket(db, admin, { space: "NV", title: "New" }).key, "NV-8");
    const t = getTicket(db, all, "NV-3");
    assert.equal(t.state, "in_review");
    assert.equal(t.parent?.key, "NV-1");
    assert.equal(t.gitBranch, "nova/nv-3");
    assert.equal(t.createdBy.name, "Linear");
    assert.equal(t.createdBy.kind, "system");
    assert.equal(getTicket(db, all, "NV-4").priority, "none");
    assert.equal(getTicket(db, all, "NV-5").dueDate, "2027-01-15");
    assert.equal(getTicket(db, all, "LAB-1").archivedAt, "2026-11-20T10:00:00.000Z");
    assert.equal(getTicket(db, all, "NV-3").updatedAt, "2026-11-02T10:00:00.000Z");
  });

  it("cuts agent notes, including a second block, text after a block and a broken block", () => {
    const { db, report } = imported();
    const one = getTicket(db, all, "NV-1");
    assert.equal(one.agentNotes, "* Files: `src/a.ts`. After NV-3.");
    assert.doesNotMatch(one.description, />>>/);
    assert.equal(
      getTicket(db, all, "NV-3").agentNotes,
      "* Note one.\n\n### Scope update (2026-11-16)\n\n* Broader.",
    );
    assert.equal(getTicket(db, all, "NV-3").description, "Body.");
    assert.equal(getTicket(db, all, "NV-5").description, "Intro.\n\nDone on 2026-11-16.");
    assert.match(getTicket(db, all, "NV-6").description, />>> Agent notes/);
    assert.deepEqual(report.notes, {
      split: 3,
      withoutBlock: 2,
      unsplit: ["NV-6"],
      extraBlocks: [{ ticket: "NV-3", titles: ["Scope update (2026-11-16)"] }],
      textAfterBlock: ["NV-5"],
    });
  });

  it("rewrites mentions and Linear addresses, keeping placeholders", () => {
    const { db, report } = imported();
    const d = getTicket(db, all, "NV-1").description;
    assert.match(d, /^Depends on NV-3, part of P-NV-2\./);
    assert.match(d, /`<appid>`/);
    assert.match(d, /\[site\]\(https:\/\/example\.com\/a\) and NV-4\./);
    assert.equal(
      getTicket(db, all, "NV-1").comments[0]?.body,
      "Linked to NV-3 and the other one (NV-4).",
    );
    const p = getProject(db, all, "P-NV-2");
    assert.equal(p.content, "Plan: NV-1 first.");
    assert.equal(p.milestones[0]?.description, "Start with NV-1.");
    assert.equal(p.comments[0]?.body, "Status: NV-1 is next.");
    assert.equal(report.linearUrlsLeft.count, 0);
  });

  it("builds each link once from both sides, including links seen on one side only", () => {
    const { db, report } = imported();
    assert.deepEqual(
      {
        blocks: report.links.blocks,
        related: report.links.related,
        duplicate: report.links.duplicate,
      },
      { blocks: 2, related: 1, duplicate: 1 },
    );
    assert.deepEqual(report.links.seenOnOneSideOnly, { blocks: 1, related: 0, duplicate: 0 });
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM ticket_links")?.n, 4);
    const side = (k: string) => getTicket(db, all, k).links.map((l) => `${l.kind} ${l.ticket.key}`);
    assert.deepEqual(side("NV-1"), ["blocks NV-3", "duplicated_by NV-4", "related LAB-1"]);
    assert.deepEqual(side("NV-5"), ["blocked_by LAB-1"]);
    assert.deepEqual(side("NV-4"), ["duplicate_of NV-1"]);
  });

  it("imports projects on two spaces, milestones in order, labels and the attachment", () => {
    const { db, report } = imported();
    const p = getProject(db, all, "P-NV-2");
    assert.deepEqual(p.spaces, ["NV", "LAB"]);
    assert.equal(p.state, "in_progress");
    assert.equal(p.startDate, "2026-10-31");
    assert.deepEqual(
      p.milestones.map((m) => [m.name, m.order]),
      [
        ["1. First", 0],
        ["2. Second", 1],
      ],
    );
    assert.equal(getTicket(db, all, "NV-1").milestone?.name, "1. First");
    assert.equal(getProject(db, all, "P-LAB-1").priority, "none");
    assert.deepEqual(getTicket(db, all, "NV-5").labels, ["Feature"]);
    assert.equal(
      db.get<{ color: string }>("SELECT color FROM labels WHERE name = 'Feature'")?.color,
      "#BB87FC",
    );
    assert.equal(db.get("SELECT 1 FROM labels WHERE name = 'To decide'"), undefined);
    assert.ok(report.ignored.some((i) => i.what === 'label "Areas"'));
    assert.equal(getTicket(db, all, "LAB-1").attachments[0]?.url, "https://example.com/video");
  });

  it("turns the decision label of open tickets into open requests", () => {
    const { db, report } = imported();
    const open = listRequests(db, all);
    assert.deepEqual(
      open.map((r) => [r.ticket, r.question, r.askedBy.name]),
      [["NV-5", "Decision needed (ticket imported from Linear)", "Linear"]],
    );
    assert.equal(report.requestsCreated, 1);
    assert.ok(report.ignored.some((i) => i.what === 'label "To decide" on LAB-1'));
  });

  it("without a decision label, imports every label and asks nothing", () => {
    const db = memoryDb();
    importLinear(db, readExport(writeNovaExport(DIR)));
    assert.deepEqual(listRequests(db, all), []);
    assert.deepEqual(getTicket(db, all, "NV-5").labels, ["Feature", "To decide"]);
  });

  it("asks the question it is given", () => {
    const db = memoryDb();
    importLinear(db, readExport(writeNovaExport(DIR)), {
      decisionLabel: "Bug",
      decisionQuestion: "Fix it?",
    });
    assert.deepEqual(
      listRequests(db, all).map((r) => [r.ticket, r.question]),
      [["NV-1", "Fix it?"]],
    );
  });

  it("writes the state history as activity, at its dates", () => {
    const { db } = imported();
    const rows = listActivity(db, all, { ticket: "NV-3" }).items.map((a) => [
      a.kind,
      a.old,
      a.new,
      a.at,
    ]);
    assert.deepEqual(rows, [
      ["state", "in_progress", "in_review", "2026-11-05T10:00:00.000Z"],
      ["state", "backlog", "in_progress", "2026-11-04T10:00:00.000Z"],
      ["created", null, "backlog", "2026-11-01T10:00:00.000Z"],
    ]);
    assert.ok(listActivity(db, all, { ticket: "NV-1" }).items.some((a) => a.kind === "comment"));
  });

  it("changes nothing when run again", () => {
    const { db } = imported();
    const before = contentHash(db);
    const again = importLinear(db, readExport(DIR), DECIDE);
    assert.deepEqual(
      Object.entries(again.changes).filter(([, n]) => n > 0),
      [],
    );
    assert.equal(contentHash(db), before);
  });

  it("updates what changed in Linear and leaves what was made in Clusterfuck", () => {
    const { db } = imported();
    const admin: Actor = { ...all, id: 1 };
    createTicket(db, admin, { space: "NV", title: "Made here" });
    addComment(db, admin, { ticket: "NV-1", body: "Local comment" });
    const request = listRequests(db, all)[0];
    assert.ok(request);
    answerRequest(db, admin, request.id, { text: "Go" });

    const data = novaExport();
    const first = data.issues[0] as { title: string; updatedAt: string };
    first.title = "Renamed in Linear";
    first.updatedAt = "2026-11-10T10:00:00.000Z";
    const report = importLinear(db, readExport(writeNovaExport(DIR, data)));
    assert.equal(report.changes.tickets, 1);
    assert.equal(getTicket(db, all, "NV-1").title, "Renamed in Linear");
    assert.equal(getTicket(db, all, "NV-8").title, "Made here");
    assert.deepEqual(
      getTicket(db, all, "NV-1").comments.map((c) => c.body),
      ["Linked to NV-3 and the other one (NV-4).", "Local comment"],
    );
    assert.equal(listRequests(db, all).length, 0);
    assert.equal(listRequests(db, all, { state: "answered" }).length, 1);
    assert.equal(listTickets(db, all, { text: "renamed" }).items[0]?.key, "NV-1");
  });

  it("skips a Linear ticket whose identifier was taken in Clusterfuck", () => {
    const db = memoryDb();
    db.run("INSERT INTO actors (kind, name, created_at) VALUES ('human', 'Nova Owner', 0)");
    db.run("INSERT INTO spaces (key, name, created_at) VALUES ('NV', 'Nova', 0)");
    const admin: Actor = { ...all, id: 1 };
    createTicket(db, admin, { space: "NV", title: "Local first" });
    const report = importLinear(db, readExport(writeNovaExport(DIR)));
    assert.ok(
      report.ignored.some((i) => i.what === "ticket NV-1" && /already used/.test(i.reason)),
    );
    assert.equal(getTicket(db, all, "NV-1").title, "Local first");
    assert.ok(report.ignored.some((i) => i.what.startsWith("link ")));
  });
});

describe("text helpers", () => {
  const maps = { projectById: new Map([["p1", "P-NV-2"]]), projectByUrl: new Map() };
  it("leave ordinary angle brackets and non-Linear links alone", () => {
    assert.equal(rewriteText("Use <game> and <path/to>", maps), "Use <game> and <path/to>");
    assert.equal(rewriteText("[a](https://example.com)", maps), "[a](https://example.com)");
    assert.equal(rewriteText("See https://linear.app/nova/issue/NV-9/x.", maps), "See NV-9.");
  });
  it("do not split text without blocks", () => {
    assert.equal(splitAgentNotes("plain\n> quote").status, "none");
    assert.equal(splitAgentNotes(">>>\nstray end").status, "unsplit");
  });
});
