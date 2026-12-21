import { AddCommentInput, type Comment, EditCommentInput } from "#shared/comments.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db } from "../db/db.ts";
import {
  assertWriteSpace,
  COMMENT_COLUMNS,
  canSee,
  getTicketCore,
  logActivity,
  toComment,
} from "./base.ts";
import { forbidden, notFound, parse } from "./errors.ts";
import { findProject } from "./projects.ts";

type CommentRow = Parameters<typeof toComment>[0] & {
  ticket_id: number | null;
  project_id: number | null;
  space_key: string;
};

function getComment(db: Db, actor: Actor, id: number): CommentRow {
  const row = db.get<CommentRow>(
    `SELECT ${COMMENT_COLUMNS}, c.ticket_id, c.project_id, coalesce(ts.key, ps.key) AS space_key
     FROM comments c
     JOIN actors a ON a.id = c.actor_id
     LEFT JOIN tickets t ON t.id = c.ticket_id LEFT JOIN spaces ts ON ts.id = t.space_id
     LEFT JOIN projects p ON p.id = c.project_id LEFT JOIN spaces ps ON ps.id = p.space_id
     WHERE c.id = ?`,
    id,
  );
  if (!row || !canSee(actor, row.space_key)) throw notFound(`Comment ${id}`);
  return row;
}

/** Comments a ticket or a project. */
export function addComment(db: Db, actor: Actor, input: AddCommentInput): Comment {
  const c = parse(AddCommentInput, input);
  const id = db.tx(() => {
    const now = Date.now();
    let ticketId: number | null = null;
    let projectId: number | null = null;
    if (c.ticket !== undefined) {
      const t = getTicketCore(db, actor, c.ticket);
      assertWriteSpace(actor, t.space_key);
      ticketId = t.id;
    } else {
      // The schema requires one of the two.
      const p = findProject(db, actor, c.project as string);
      assertWriteSpace(actor, p.spaces[0] as string);
      projectId = p.id;
    }
    const { lastId } = db.run(
      `INSERT INTO comments (ticket_id, project_id, body, actor_id, actor_label, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ticketId,
      projectId,
      c.body,
      actor.id,
      actor.label,
      now,
      now,
    );
    logActivity(db, actor, { ticketId, projectId, kind: "comment", new: String(lastId), at: now });
    if (ticketId !== null) db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, ticketId);
    else db.run("UPDATE projects SET updated_at = ? WHERE id = ?", now, projectId);
    return lastId;
  });
  return toComment(getComment(db, actor, id));
}

/** Only the author edits a comment. */
export function editComment(db: Db, actor: Actor, id: number, input: EditCommentInput): Comment {
  const { body } = parse(EditCommentInput, input);
  db.tx(() => {
    const c = getComment(db, actor, id);
    assertWriteSpace(actor, c.space_key);
    if (c.actor_id !== actor.id) throw forbidden("Only the author can edit this comment.");
    if (c.body !== body)
      db.run("UPDATE comments SET body = ?, updated_at = ? WHERE id = ?", body, Date.now(), id);
  });
  return toComment(getComment(db, actor, id));
}
