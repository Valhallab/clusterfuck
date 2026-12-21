import { type Attachment, AttachmentInput } from "#shared/tickets.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import { assertWriteSpace, getTicketCore, iso, logActivity } from "./base.ts";
import { notFound, parse } from "./errors.ts";

/** Attaches an https link to a ticket. */
export function addAttachment(
  db: Db,
  actor: Actor,
  ticket: string,
  input: AttachmentInput,
): Attachment {
  const a = parse(AttachmentInput, input);
  return db.tx(() => {
    const t = getTicketCore(db, actor, ticket);
    assertWriteSpace(actor, t.space_key);
    const now = Date.now();
    const { lastId } = db.run(
      `INSERT INTO attachments (ticket_id, title, subtitle, url, actor_id, actor_label, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      t.id,
      a.title,
      a.subtitle,
      a.url,
      actor.id,
      actor.label,
      now,
    );
    logActivity(db, actor, { ticketId: t.id, kind: "attachment_added", new: a.url, at: now });
    db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, t.id);
    return { id: lastId, title: a.title, subtitle: a.subtitle, url: a.url, createdAt: iso(now) };
  });
}

export function removeAttachment(db: Db, actor: Actor, ticket: string, id: number): void {
  db.tx(() => {
    const t = getTicketCore(db, actor, ticket);
    assertWriteSpace(actor, t.space_key);
    const a = db.get<{ url: string }>(
      "SELECT url FROM attachments WHERE id = ? AND ticket_id = ?",
      id,
      t.id,
    );
    if (!a) throw notFound(`Attachment ${id} on ${t.key}`);
    db.run("DELETE FROM attachments WHERE id = ?", id);
    const now = Date.now();
    logActivity(db, actor, { ticketId: t.id, kind: "attachment_removed", old: a.url, at: now });
    db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, t.id);
  });
}
