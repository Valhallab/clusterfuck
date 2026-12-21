import { type ActorInfo, CreateActorInput } from "#shared/actors.ts";
import type { Db } from "../db/db.ts";
import { iso } from "./base.ts";
import { notFound, parse } from "./errors.ts";

type ActorRow = { id: number; kind: ActorInfo["kind"]; name: string; disabled_at: number | null };

const toInfo = (r: ActorRow): ActorInfo => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  disabledAt: iso(r.disabled_at),
});

/** Every actor (assignee pickers, activity filters). Names are not secret. */
export function listActors(db: Db, includeDisabled = false): ActorInfo[] {
  return db
    .all<ActorRow>(
      `SELECT id, kind, name, disabled_at FROM actors ${includeDisabled ? "" : "WHERE disabled_at IS NULL"} ORDER BY kind, name`,
    )
    .map(toInfo);
}

/**
 * Creates an actor row. Called by the access layer (accounts, agent tokens), never exposed
 * as is: who may create actors is decided there.
 */
export function createActor(db: Db, input: CreateActorInput): ActorInfo {
  const a = parse(CreateActorInput, input);
  const { lastId } = db.run(
    "INSERT INTO actors (kind, name, created_at) VALUES (?, ?, ?)",
    a.kind,
    a.name,
    Date.now(),
  );
  return { id: lastId, kind: a.kind, name: a.name, disabledAt: null };
}

/** Disables an actor: it keeps its history, can no longer be assigned. */
export function disableActor(db: Db, id: number): ActorInfo {
  db.run("UPDATE actors SET disabled_at = coalesce(disabled_at, ?) WHERE id = ?", Date.now(), id);
  const row = db.get<ActorRow>("SELECT id, kind, name, disabled_at FROM actors WHERE id = ?", id);
  if (!row) throw notFound(`Actor ${id}`);
  return toInfo(row);
}
