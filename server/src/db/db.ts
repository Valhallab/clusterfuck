import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";

export type Param = SQLInputValue;
export type Row = Record<string, unknown>;

const MIGRATIONS_DIR = join(import.meta.dirname, "migrations");
const MIGRATION_NAME = /^\d{4}_[a-z0-9_]+\.sql$/;

/**
 * Thin synchronous wrapper over node:sqlite: cached prepared statements,
 * positional parameters only, nested transactions through savepoints,
 * and a query counter used by tests to prove fixed query counts.
 */
export class Db {
  readonly raw: DatabaseSync;
  /** Number of statements executed since open (tests read it to catch N+1). */
  queries = 0;
  private readonly statements = new Map<string, StatementSync>();
  private depth = 0;

  constructor(path: string) {
    this.raw = new DatabaseSync(path);
    this.raw.exec("PRAGMA foreign_keys = ON");
    this.raw.exec("PRAGMA busy_timeout = 5000");
    if (path !== ":memory:") {
      this.raw.exec("PRAGMA journal_mode = WAL");
      this.raw.exec("PRAGMA synchronous = NORMAL");
    }
  }

  private stmt(sql: string): StatementSync {
    let s = this.statements.get(sql);
    if (!s) {
      s = this.raw.prepare(sql);
      this.statements.set(sql, s);
    }
    this.queries++;
    return s;
  }

  // node:sqlite rows have a null prototype; callers get plain objects.
  all<T = Row>(sql: string, ...params: Param[]): T[] {
    return this.stmt(sql)
      .all(...params)
      .map((r) => ({ ...r }) as T);
  }

  get<T = Row>(sql: string, ...params: Param[]): T | undefined {
    const r = this.stmt(sql).get(...params);
    return r === undefined ? undefined : ({ ...r } as T);
  }

  /** A row that must exist (an id just written, an aggregate): throws otherwise. */
  one<T = Row>(sql: string, ...params: Param[]): T {
    const r = this.get<T>(sql, ...params);
    if (r === undefined) throw new Error(`Expected a row from: ${sql.slice(0, 80)}`);
    return r;
  }

  run(sql: string, ...params: Param[]): { changes: number; lastId: number } {
    const r = this.stmt(sql).run(...params);
    return { changes: Number(r.changes), lastId: Number(r.lastInsertRowid) };
  }

  /** Runs fn atomically. Nested calls become savepoints of the outer transaction. */
  tx<T>(fn: () => T): T {
    const outer = this.depth === 0;
    const name = `sp${this.depth}`;
    this.raw.exec(outer ? "BEGIN IMMEDIATE" : `SAVEPOINT ${name}`);
    this.depth++;
    try {
      const result = fn();
      this.raw.exec(outer ? "COMMIT" : `RELEASE ${name}`);
      return result;
    } catch (error) {
      // SQLite may have ended the transaction itself (a full disk): nothing is left to undo, and
      // the first error is the one to report.
      if (this.raw.isTransaction)
        this.raw.exec(outer ? "ROLLBACK" : `ROLLBACK TO ${name}; RELEASE ${name}`);
      throw error;
    } finally {
      // Once, whatever failed, the commit included: a wrong depth would turn every later
      // transaction into a savepoint of nothing, and no write would pass until a restart.
      this.depth--;
    }
  }

  close(): void {
    this.statements.clear();
    this.raw.close();
  }
}

/** Applies every pending migration file, each in its own transaction. Returns the names applied. */
export function migrate(db: Db, dir = MIGRATIONS_DIR): string[] {
  db.raw.exec(
    "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL) STRICT",
  );
  const done = new Set(
    db.all<{ name: string }>("SELECT name FROM schema_migrations").map((r) => r.name),
  );
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const bad = files.filter((f) => !MIGRATION_NAME.test(f));
  if (bad.length)
    throw new Error(`Bad migration file name (want NNNN_topic.sql): ${bad.join(", ")}`);
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    db.tx(() => {
      db.raw.exec(sql);
      db.run("INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)", file, Date.now());
    });
    applied.push(file);
  }
  return applied;
}

/** Opens (creating if needed) the database file and brings its schema up to date. */
export function openDb(path: string): Db {
  const db = new Db(path);
  migrate(db);
  return db;
}
