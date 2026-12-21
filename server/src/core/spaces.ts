import { OPEN_STATES } from "#shared/common.ts";
import { type Space, SpaceInput } from "#shared/spaces.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import { assertAllSpaces, jsonList, spaceScope } from "./base.ts";
import { conflict, parse } from "./errors.ts";

/** Spaces the actor can see, with ticket counts. */
export function listSpaces(db: Db, actor: Actor): Space[] {
  const scope = spaceScope(actor, "s.key");
  return db.all<Space>(
    `SELECT s.key, s.name, s.last_number AS lastNumber,
       (SELECT count(*) FROM tickets t WHERE t.space_id = s.id) AS ticketCount,
       (SELECT count(*) FROM tickets t WHERE t.space_id = s.id
          AND t.state IN (SELECT value FROM json_each(?))) AS openCount
     FROM spaces s WHERE ${scope.sql} ORDER BY s.key`,
    jsonList(OPEN_STATES),
    ...scope.params,
  );
}

/** A new space; needs a token allowed on all spaces. */
export function createSpace(db: Db, actor: Actor, input: SpaceInput): Space {
  const s = parse(SpaceInput, input);
  return db.tx(() => {
    assertAllSpaces(actor);
    if (db.get("SELECT 1 FROM spaces WHERE key = ?", s.key))
      throw conflict(`key: space ${s.key} already exists`);
    db.run(
      "INSERT INTO spaces (key, name, created_at) VALUES (?, ?, ?)",
      s.key,
      s.name,
      Date.now(),
    );
    return { key: s.key, name: s.name, lastNumber: 0, ticketCount: 0, openCount: 0 };
  });
}
