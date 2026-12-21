import {
  AnswerInput,
  AskOwnerInput,
  type OwnerRequest,
  RequestListQuery,
} from "#shared/requests.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import {
  actorRef,
  assertWriteSpace,
  canSee,
  getTicketCore,
  iso,
  jsonList,
  logActivity,
  spaceScope,
  splitKey,
} from "./base.ts";
import { conflict, forbidden, invalid, notFound, parse } from "./errors.ts";

export type RequestRow = {
  id: number;
  ticket_id: number;
  asked_by: number;
  ticket_key: string;
  ticket_title: string;
  space_key: string;
  question: string;
  choices: string | null;
  state: string;
  asked_at: number;
  asked_label: string | null;
  ask_id: number;
  ask_kind: string;
  ask_name: string;
  answer_choice: string | null;
  answer_text: string | null;
  closed_at: number | null;
  close_id: number | null;
  close_kind: string | null;
  close_name: string | null;
};

/** SELECT list + joins for owner requests; callers add WHERE / ORDER BY. */
export const REQUEST_SQL = `
  SELECT r.id, r.ticket_id, r.asked_by, s.key || '-' || t.number AS ticket_key, t.title AS ticket_title,
    s.key AS space_key, r.question, r.choices, r.state, r.asked_at, r.asked_label,
    aa.id AS ask_id, aa.kind AS ask_kind, aa.name AS ask_name,
    r.answer_choice, r.answer_text, r.closed_at, ca.id AS close_id, ca.kind AS close_kind,
    ca.name AS close_name
  FROM owner_requests r
  JOIN tickets t ON t.id = r.ticket_id
  JOIN spaces s ON s.id = t.space_id
  JOIN actors aa ON aa.id = r.asked_by
  LEFT JOIN actors ca ON ca.id = r.closed_by`;

export function toRequest(r: RequestRow): OwnerRequest {
  return {
    id: r.id,
    ticket: r.ticket_key,
    ticketTitle: r.ticket_title,
    question: r.question,
    choices: r.choices === null ? null : (JSON.parse(r.choices) as string[]),
    state: r.state as OwnerRequest["state"],
    askedBy: actorRef(r.ask_id, r.ask_kind, r.ask_name),
    askedLabel: r.asked_label,
    askedAt: iso(r.asked_at),
    answer: r.state === "answered" ? { choice: r.answer_choice, text: r.answer_text } : null,
    closedBy:
      r.close_id === null ? null : actorRef(r.close_id, r.close_kind ?? "", r.close_name ?? ""),
    closedAt: iso(r.closed_at),
  };
}

function getRequestRow(db: Db, actor: Actor, id: number): RequestRow {
  const row = db.get<RequestRow>(`${REQUEST_SQL} WHERE r.id = ?`, id);
  if (!row || !canSee(actor, row.space_key)) throw notFound(`Request ${id}`);
  return row;
}

function getRequest(db: Db, actor: Actor, id: number): OwnerRequest {
  return toRequest(getRequestRow(db, actor, id));
}

/** An agent (or anyone) asks the owner a question on a ticket. */
export function askOwner(db: Db, actor: Actor, input: AskOwnerInput): OwnerRequest {
  const q = parse(AskOwnerInput, input);
  return db.tx(() => {
    const t = getTicketCore(db, actor, q.ticket);
    assertWriteSpace(actor, t.space_key);
    const now = Date.now();
    const { lastId } = db.run(
      `INSERT INTO owner_requests (ticket_id, question, choices, state, asked_by, asked_label, asked_at)
       VALUES (?, ?, ?, 'open', ?, ?, ?)`,
      t.id,
      q.question,
      q.choices ? JSON.stringify(q.choices) : null,
      actor.id,
      actor.label,
      now,
    );
    logActivity(db, actor, {
      ticketId: t.id,
      kind: "request_opened",
      new: q.question.slice(0, 200),
      at: now,
    });
    db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, t.id);
    return getRequest(db, actor, lastId);
  });
}

/** The owner answers. Only humans answer: an agent cannot decide for the owner. */
export function answerRequest(db: Db, actor: Actor, id: number, input: AnswerInput): OwnerRequest {
  const a = parse(AnswerInput, input);
  return db.tx(() => {
    const r = getRequestRow(db, actor, id);
    assertWriteSpace(actor, r.space_key);
    if (actor.kind !== "human") throw forbidden("Only a human can answer a request to the owner.");
    if (r.state !== "open")
      throw conflict(`Request ${id} is ${r.state}: only open requests take an answer.`);
    const choices = r.choices === null ? null : (JSON.parse(r.choices) as string[]);
    if (a.choice !== undefined) {
      if (!choices) throw invalid("choice: this request has no choices; answer with text");
      if (!choices.includes(a.choice))
        throw invalid(`choice: must be one of ${choices.map((c) => JSON.stringify(c)).join(", ")}`);
    }
    const now = Date.now();
    db.run(
      `UPDATE owner_requests SET state = 'answered', answer_choice = ?, answer_text = ?,
         closed_by = ?, closed_at = ? WHERE id = ?`,
      a.choice ?? null,
      a.text?.trim() ? a.text : null,
      actor.id,
      now,
      id,
    );
    const ticketId = r.ticket_id;
    logActivity(db, actor, {
      ticketId,
      kind: "request_answered",
      new: (a.choice ?? a.text ?? "").slice(0, 200),
      at: now,
    });
    db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, ticketId);
    return getRequest(db, actor, id);
  });
}

/** Withdrawn by whoever asked, or by a human. */
export function withdrawRequest(db: Db, actor: Actor, id: number): OwnerRequest {
  return db.tx(() => {
    const r = getRequestRow(db, actor, id);
    assertWriteSpace(actor, r.space_key);
    if (r.asked_by !== actor.id && actor.kind !== "human")
      throw forbidden("Only the actor who asked, or a human, can withdraw this request.");
    if (r.state !== "open")
      throw conflict(`Request ${id} is ${r.state}: only open requests can be withdrawn.`);
    const now = Date.now();
    db.run(
      "UPDATE owner_requests SET state = 'withdrawn', closed_by = ?, closed_at = ? WHERE id = ?",
      actor.id,
      now,
      id,
    );
    const ticketId = r.ticket_id;
    logActivity(db, actor, { ticketId, kind: "request_withdrawn", at: now });
    db.run("UPDATE tickets SET updated_at = ? WHERE id = ?", now, ticketId);
    return getRequest(db, actor, id);
  });
}

/** Requests by state (open by default), newest first. */
export function listRequests(db: Db, actor: Actor, query: RequestListQuery = {}): OwnerRequest[] {
  const q = parse(RequestListQuery, query);
  const where = ["r.state = ?"];
  const params: Param[] = [q.state];
  const scope = spaceScope(actor, "s.key");
  where.push(scope.sql);
  params.push(...scope.params);
  if (q.space) {
    where.push("s.key IN (SELECT value FROM json_each(?))");
    params.push(jsonList(q.space));
  }
  if (q.ticket) {
    const { space, number } = splitKey(q.ticket);
    where.push("s.key = ? AND t.number = ?");
    params.push(space, number);
  }
  if (q.askedBy !== undefined) {
    where.push("r.asked_by = ?");
    params.push(q.askedBy);
  }
  params.push(q.limit);
  return db
    .all<RequestRow>(
      `${REQUEST_SQL} WHERE ${where.join(" AND ")} ORDER BY r.asked_at DESC, r.id DESC LIMIT ?`,
      ...params,
    )
    .map(toRequest);
}
