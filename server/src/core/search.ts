import { type SearchHit, SearchQuery } from "#shared/search.ts";
import type { Actor } from "../auth/actor.ts";
import type { Db, Param } from "../db/db.ts";
import { jsonList, type Sql, spaceScope, splitKey } from "./base.ts";
import { parse } from "./errors.ts";

const KEY = /^\s*([A-Za-z][A-Za-z0-9]{1,9})-([1-9][0-9]{0,8})\s*$/;

/**
 * Turns free text into a safe FTS5 query: every word is quoted (FTS5 syntax in the input
 * is never interpreted) and the last one matches as a prefix. Null when there is no word.
 */
export function ftsQuery(text: string): string | null {
  const words = text.match(/[\p{L}\p{N}_]+/gu)?.slice(0, 20);
  if (!words?.length) return null;
  return words
    .map((w, i) => `"${w.replaceAll('"', '""')}"${i === words.length - 1 ? "*" : ""}`)
    .join(" ");
}

/**
 * Best first. bm25 weighs a word by how many tickets hold it, hidden ones included, which an actor
 * could read back from the order of tickets of its own. An actor limited to some spaces gets the
 * tickets whose title holds every word, then the others, latest change first.
 */
function ranking(actor: Actor, match: string): Sql {
  if (actor.spaces === "all") return { sql: "bm25(tickets_fts, 10.0, 2.0, 1.0, 1.0)", params: [] };
  return {
    sql: `t.id IN (SELECT rowid FROM tickets_fts WHERE tickets_fts MATCH ?) DESC,
         t.updated_at DESC, t.id DESC`,
    params: [`title : (${match})`],
  };
}

type HitRow = { id: number; key: string; title: string; state: string };

/** Full-text search on title, description, agent notes and comments; an exact identifier comes first. */
export function searchTickets(db: Db, actor: Actor, query: SearchQuery): SearchHit[] {
  const q = parse(SearchQuery, query);
  const scope = spaceScope(actor, "s.key");
  const where = [scope.sql];
  const params: Param[] = [...scope.params];
  if (q.space) {
    where.push("s.key IN (SELECT value FROM json_each(?))");
    params.push(jsonList(q.space));
  }
  if (!q.includeArchived) where.push("t.archived_at IS NULL");

  const hits: HitRow[] = [];
  const snippets = new Map<number, string>();
  const exact = q.q.match(KEY);
  if (exact) {
    const { space, number } = splitKey(`${exact[1]}-${exact[2]}`.toUpperCase());
    const row = db.get<HitRow>(
      `SELECT t.id, s.key || '-' || t.number AS key, t.title, t.state
       FROM tickets t JOIN spaces s ON s.id = t.space_id
       WHERE s.key = ? AND t.number = ? AND ${where.join(" AND ")}`,
      space,
      number,
      ...params,
    );
    if (row) hits.push(row);
  }
  const match = ftsQuery(q.q);
  if (match) {
    const rank = ranking(actor, match);
    const rows = db.all<HitRow>(
      `SELECT t.id, s.key || '-' || t.number AS key, t.title, t.state
       FROM tickets_fts f
       JOIN tickets t ON t.id = f.rowid
       JOIN spaces s ON s.id = t.space_id
       WHERE tickets_fts MATCH ? AND ${where.join(" AND ")}
       ORDER BY ${rank.sql}
       LIMIT ?`,
      match,
      ...params,
      ...rank.params,
      q.limit,
    );
    const others = rows.filter((r) => r.id !== hits[0]?.id);
    hits.push(...others);
    // Apart, for the page only: in the query above, a snippet would be made for every match.
    // "+rowid": FTS5 would otherwise run the whole match again for each id.
    for (const s of db.all<{ id: number; snippet: string }>(
      `SELECT rowid AS id, snippet(tickets_fts, -1, '[', ']', '…', 12) AS snippet
       FROM tickets_fts WHERE tickets_fts MATCH ? AND +rowid IN (SELECT value FROM json_each(?))`,
      match,
      jsonList(others.map((r) => r.id)),
    ))
      snippets.set(s.id, s.snippet);
  }
  return hits.slice(0, q.limit).map(({ id, key, title, state }) => ({
    key,
    title,
    state: state as SearchHit["state"],
    snippet: snippets.get(id) ?? "",
  }));
}
