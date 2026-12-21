import { LinkInput, type NewLinkKind, type TicketLink } from "#shared/tickets.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import {
  assertWriteSpace,
  canSee,
  getTicketCore,
  logActivity,
  type TicketCore,
  ticketRef,
} from "./base.ts";
import { conflict, invalid, notFound, parse } from "./errors.ts";

type Stored = { kind: "blocks" | "duplicate" | "related"; from: number; to: number };

/** Normalises a link seen from `ticket` into its stored form. */
export function normaliseLink(kind: NewLinkKind, ticket: number, target: number): Stored {
  switch (kind) {
    case "blocks":
      return { kind: "blocks", from: ticket, to: target };
    case "blocked_by":
      return { kind: "blocks", from: target, to: ticket };
    case "duplicate_of":
      return { kind: "duplicate", from: ticket, to: target };
    case "related":
      return { kind: "related", from: Math.min(ticket, target), to: Math.max(ticket, target) };
  }
}

/** How a stored link reads from each side, for activity rows. */
export const SIDES = {
  blocks: ["blocks", "blocked_by"],
  duplicate: ["duplicate_of", "duplicated_by"],
  related: ["related", "related"],
} as const;

/**
 * Inserts a link between two tickets already checked for access. Refuses self links,
 * existing links and contradictory pairs (A blocks B while B blocks A).
 * Logs `link_added` on both tickets. Returns the new link id.
 */
export function insertLink(
  db: Db,
  actor: Actor,
  kind: NewLinkKind,
  a: Pick<TicketCore, "id" | "key">,
  b: Pick<TicketCore, "id" | "key">,
  at = Date.now(),
): number {
  if (a.id === b.id) throw invalid(`target: a ticket cannot be linked to itself (${a.key})`);
  const s = normaliseLink(kind, a.id, b.id);
  const existing = db.get<{ kind: string; from_id: number }>(
    `SELECT kind, from_id FROM ticket_links
     WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)`,
    s.from,
    s.to,
    s.to,
    s.from,
  );
  if (existing) {
    if (existing.kind === s.kind && (s.kind === "related" || existing.from_id === s.from))
      throw conflict(`${a.key} and ${b.key} already have this link`);
    if (existing.kind === s.kind)
      throw conflict(
        `${b.key} already ${s.kind === "blocks" ? "blocks" : "is a duplicate of"} ${a.key}: remove that link first`,
      );
    throw conflict(
      `${a.key} and ${b.key} are already linked (${existing.kind}): remove that link first`,
    );
  }
  const { lastId } = db.run(
    "INSERT INTO ticket_links (kind, from_id, to_id, created_at, created_by) VALUES (?, ?, ?, ?, ?)",
    s.kind,
    s.from,
    s.to,
    at,
    actor.id,
  );
  const [fromSide, toSide] = SIDES[s.kind];
  const from = s.from === a.id ? a : b;
  const to = s.from === a.id ? b : a;
  logActivity(db, actor, {
    ticketId: from.id,
    kind: "link_added",
    new: `${fromSide} ${to.key}`,
    at,
  });
  logActivity(db, actor, { ticketId: to.id, kind: "link_added", new: `${toSide} ${from.key}`, at });
  db.run("UPDATE tickets SET updated_at = ? WHERE id IN (?, ?)", at, a.id, b.id);
  return lastId;
}

/** Links `ticket` to `input.target`. Both tickets must be visible; writing needs the ticket's space. */
export function addLink(db: Db, actor: Actor, ticket: string, input: LinkInput): TicketLink {
  const l = parse(LinkInput, input);
  return db.tx(() => {
    const a = getTicketCore(db, actor, ticket);
    assertWriteSpace(actor, a.space_key);
    const b = getTicketCore(db, actor, l.target);
    const id = insertLink(db, actor, l.kind, a, b);
    return { id, kind: l.kind, ticket: ticketRef(b) };
  });
}

/** Removes a link of `ticket` by its id (as listed in the ticket's links). */
export function removeLink(db: Db, actor: Actor, ticket: string, linkId: number): void {
  db.tx(() => {
    const a = getTicketCore(db, actor, ticket);
    assertWriteSpace(actor, a.space_key);
    const link = db.get<{ kind: Stored["kind"]; from_id: number; to_id: number }>(
      "SELECT kind, from_id, to_id FROM ticket_links WHERE id = ? AND (from_id = ? OR to_id = ?)",
      linkId,
      a.id,
      a.id,
    );
    if (!link) throw notFound(`Link ${linkId} on ${a.key}`);
    const keys = db.all<{ id: number; key: string; space: string }>(
      `SELECT t.id, s.key || '-' || t.number AS key, s.key AS space FROM tickets t
       JOIN spaces s ON s.id = t.space_id WHERE t.id IN (?, ?)`,
      link.from_id,
      link.to_id,
    );
    // The other ticket must be visible too: a hidden link reads as missing.
    if (!keys.every((k) => canSee(actor, k.space))) throw notFound(`Link ${linkId} on ${a.key}`);
    const keyOf = (id: number) => keys.find((k) => k.id === id)?.key ?? "";
    db.run("DELETE FROM ticket_links WHERE id = ?", linkId);
    const at = Date.now();
    const [fromSide, toSide] = SIDES[link.kind];
    logActivity(db, actor, {
      ticketId: link.from_id,
      kind: "link_removed",
      old: `${fromSide} ${keyOf(link.to_id)}`,
      at,
    });
    logActivity(db, actor, {
      ticketId: link.to_id,
      kind: "link_removed",
      old: `${toSide} ${keyOf(link.from_id)}`,
      at,
    });
    db.run("UPDATE tickets SET updated_at = ? WHERE id IN (?, ?)", at, link.from_id, link.to_id);
  });
}
