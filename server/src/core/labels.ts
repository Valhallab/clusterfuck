import { type Label, LabelInput, UpdateLabelInput } from "#shared/labels.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import { assertAllSpaces, spaceScope } from "./base.ts";
import { conflict, notFound, parse } from "./errors.ts";

/** Every label, with the number of tickets the actor can see that carry it. */
export function listLabels(db: Db, actor: Actor): Label[] {
  const scope = spaceScope(actor, "s.key");
  return db.all<Label>(
    `SELECT l.name, l.description, l.color,
       (SELECT count(*) FROM ticket_labels tl JOIN tickets t ON t.id = tl.ticket_id
          JOIN spaces s ON s.id = t.space_id WHERE tl.label_id = l.id AND ${scope.sql}) AS ticketCount
     FROM labels l ORDER BY l.name`,
    ...scope.params,
  );
}

function getLabelId(db: Db, name: string): number {
  const row = db.get<{ id: number }>("SELECT id FROM labels WHERE name = ?", name);
  if (!row) throw notFound(`Label "${name}"`);
  return row.id;
}

function assertFree(db: Db, name: string, except = 0): void {
  if (db.get("SELECT 1 FROM labels WHERE name = ? AND id <> ?", name, except))
    throw conflict(`name: a label named "${name}" already exists`);
}

/** Labels are shared by every space: changing them needs a token allowed on all spaces. */
export function createLabel(db: Db, actor: Actor, input: LabelInput): Label {
  const l = parse(LabelInput, input);
  return db.tx(() => {
    assertAllSpaces(actor);
    assertFree(db, l.name);
    const now = Date.now();
    db.run(
      "INSERT INTO labels (name, description, color, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
      l.name,
      l.description,
      l.color,
      now,
      now,
    );
    return { name: l.name, description: l.description, color: l.color, ticketCount: 0 };
  });
}

export function updateLabel(db: Db, actor: Actor, name: string, input: UpdateLabelInput): Label {
  const l = parse(UpdateLabelInput, input);
  db.tx(() => {
    assertAllSpaces(actor);
    const id = getLabelId(db, name);
    if (l.name !== undefined) assertFree(db, l.name, id);
    db.run(
      `UPDATE labels SET name = coalesce(?, name), description = coalesce(?, description),
         color = coalesce(?, color), updated_at = ? WHERE id = ?`,
      l.name ?? null,
      l.description ?? null,
      l.color ?? null,
      Date.now(),
      id,
    );
  });
  const finalName = l.name ?? name;
  return listLabels(db, actor).find(
    (x) => x.name.toLowerCase() === finalName.toLowerCase(),
  ) as Label;
}

/** Deletes a label and removes it from every ticket. */
export function deleteLabel(db: Db, actor: Actor, name: string): void {
  db.tx(() => {
    assertAllSpaces(actor);
    db.run("DELETE FROM labels WHERE id = ?", getLabelId(db, name));
  });
}
