import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OPEN_STATES, TICKET_STATES } from "#shared/common.ts";
import type { Actor } from "../auth/actor.ts";
import { getOverview, getTicket, listActivity, listProjects, listTickets } from "../core/index.ts";
import type { Db } from "../db/db.ts";
import { memoryDb, world } from "../test/helpers.ts";
import { isUnused, seedDemo } from "./seed.ts";

const reader: Actor = {
  id: 0,
  kind: "human",
  name: "Reader",
  label: null,
  canWrite: false,
  spaces: "all",
};
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 5, 15, 12);

function demo(now: number): Db {
  const db = memoryDb();
  seedDemo(db, now);
  return db;
}

describe("demonstration", () => {
  const later = NOW + 40 * DAY;
  const db = demo(NOW);
  const dbLater = demo(later);

  it("fills every panel of the overview", () => {
    const o = getOverview(db, reader, { days: 90 }, NOW);
    const done = o.perDay.map((d) => d.done);
    const sum = (days: number[]) => days.reduce((a, b) => a + b, 0);
    assert.ok(sum(done.slice(-30)) > 20);
    assert.ok(sum(done.slice(-60, -30)) > 5);
    assert.ok(sum(done.slice(0, 30)) > 5);
    assert.ok(o.openRequests.latest.some((r) => r.choices));
    assert.ok(o.openRequests.latest.some((r) => !r.choices));
    const agents = new Set(o.agentActivity.map((a) => a.actor.name));
    assert.equal(agents.size, 3);
    const progress = o.projects.map((p) => p.progress.done / p.progress.total);
    assert.equal(progress.length, 6);
    assert.ok(new Set(progress).size > 4);
  });

  it("has tickets in every state, dated from their history, none in the future", () => {
    const { items } = listTickets(db, reader, { limit: 200 });
    assert.deepEqual([...new Set(items.map((t) => t.state))].sort(), [...TICKET_STATES].sort());
    for (const { key } of items) {
      const t = getTicket(db, reader, key);
      const last = listActivity(db, reader, { ticket: key }).items[0]?.at ?? "";
      assert.ok(Date.parse(last) <= NOW, key);
      assert.ok(Date.parse(t.createdAt) >= NOW - 90 * DAY, key);
      if ((OPEN_STATES as readonly string[]).includes(t.state)) assert.equal(t.completedAt, null);
      if (t.startedAt && t.completedAt) assert.ok(t.startedAt < t.completedAt, key);
    }
  });

  it("is the same every time, moved to the day of the launch", () => {
    const rows = (db: Db, now: number) =>
      listActivity(db, reader, { limit: 200 }).items.map((a) => ({
        ...a,
        at: now - Date.parse(a.at),
      }));
    assert.deepEqual(rows(db, NOW), rows(dbLater, later));
    assert.deepEqual(
      listProjects(db, reader).map((p) => p.name),
      listProjects(dbLater, reader).map((p) => p.name),
    );
  });

  it("refuses a database already used, writes nothing and gives the clock back", () => {
    const used = world().db;
    assert.equal(isUnused(used), false);
    const clock = Date.now;
    assert.throws(() => seedDemo(used), /unused database/);
    assert.equal(Date.now, clock);
    assert.equal(listTickets(used, reader).items.length, 0);
    assert.equal(isUnused(memoryDb()), true);
  });
});
