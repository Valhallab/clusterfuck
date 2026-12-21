// SQLite helpers shared by backup and restore.
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

/**
 * Consistent copy of a database in use (VACUUM INTO reads one snapshot, WAL included).
 * Never copy the file by hand: the -wal file holds committed data the main file lacks.
 */
export function snapshotDatabase(source: string, target: string): void {
  if (!existsSync(source))
    throw new Error(`no database at ${source}: check DATABASE_PATH and the /data volume`);
  const db = new DatabaseSync(source);
  try {
    db.exec("PRAGMA busy_timeout = 30000");
    db.prepare("VACUUM INTO ?").run(target);
  } finally {
    db.close();
  }
}

/** Throws unless the file is a sound database of this application. */
export function checkDatabase(file: string): void {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch {
    throw new Error("the file is not a SQLite database");
  }
  try {
    const rows = db.prepare("PRAGMA integrity_check").all() as { integrity_check: string }[];
    const problems = rows.map((r) => r.integrity_check).filter((m) => m !== "ok");
    if (problems.length)
      throw new Error(`integrity check failed: ${problems.slice(0, 3).join("; ")}`);
    const tables = db
      .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
      .get();
    if (!tables) throw new Error("not a Clusterfuck database (no schema_migrations table)");
  } finally {
    db.close();
  }
}
