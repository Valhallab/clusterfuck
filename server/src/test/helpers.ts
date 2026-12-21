// Test helpers: an in-memory database with invented data (publisher "nova").
import type { Actor } from "../auth/actor.ts";
import { createActor } from "../core/actors.ts";
import { createLabel } from "../core/labels.ts";
import { createSpace } from "../core/spaces.ts";
import { type Db, openDb } from "../db/db.ts";

export const memoryDb = (): Db => openDb(":memory:");

export type World = { db: Db; owner: Actor; agent: Actor; reader: Actor; nvOnly: Actor };

/** Two spaces (NV, LAB), three labels, a human owner, a write agent, a read-only agent, an NV-only agent. */
export function world(): World {
  const db = memoryDb();
  const ownerRow = createActor(db, { kind: "human", name: "Nova Owner" });
  const agentRow = createActor(db, { kind: "agent", name: "Nova Agent" });
  const readerRow = createActor(db, { kind: "agent", name: "Nova Reader" });
  const nvRow = createActor(db, { kind: "agent", name: "Nova NV agent" });
  const owner: Actor = { ...ownerRow, label: null, canWrite: true, spaces: "all" };
  const agent: Actor = { ...agentRow, label: "Run NV-1", canWrite: true, spaces: "all" };
  const reader: Actor = { ...readerRow, label: null, canWrite: false, spaces: "all" };
  const nvOnly: Actor = { ...nvRow, label: null, canWrite: true, spaces: ["NV"] };
  createSpace(db, owner, { key: "NV", name: "Nova" });
  createSpace(db, owner, { key: "LAB", name: "Nova Lab" });
  createLabel(db, owner, { name: "Bug", color: "#eb5757" });
  createLabel(db, owner, { name: "Feature", color: "#BB87FC", description: "New things" });
  createLabel(db, owner, { name: "Chore", color: "#95A2B3" });
  return { db, owner, agent, reader, nvOnly };
}

/** Runs fn and returns how many SQL statements it executed. */
export function countQueries(db: Db, fn: () => void): number {
  const before = db.queries;
  fn();
  return db.queries - before;
}
