// npm run restore -- <backup.db.gz | object name> [--force]
// Puts a backup in place of the database. Stop the server first.
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";
import { loadEnv } from "../server/src/env.ts";
import { loadBackupConfig } from "./config.ts";
import { getObject } from "./s3.ts";
import { checkDatabase } from "./snapshot.ts";

const SUFFIXES = ["", "-wal", "-shm"];
/** A backup is never larger than this once unpacked; stops a gzip bomb. */
const MAX_DATABASE_BYTES = 2 * 1024 ** 3;

/**
 * Catches a server in the middle of a write only: an idle running server holds no lock and cannot
 * be told from a stopped one, so the guide tells the operator to stop it.
 */
function assertNotInUse(databasePath: string): void {
  const db = new DatabaseSync(databasePath);
  try {
    db.exec("PRAGMA busy_timeout = 0");
    db.exec("BEGIN EXCLUSIVE");
    db.exec("ROLLBACK");
  } catch (error) {
    // A damaged file is exactly what a restore is for: only a lock is a reason to refuse.
    if (!/locked|busy/i.test((error as Error).message)) return;
    throw new Error("the database is in use: stop the server first");
  } finally {
    db.close();
  }
}

/** Refuses, before anything is downloaded, when a database is in the way. */
function assertCanReplace(databasePath: string, force: boolean): void {
  if (!force && SUFFIXES.some((s) => existsSync(databasePath + s)))
    throw new Error(
      `${databasePath} already exists: stop the server and add --force to replace it (the old files are kept as *.before-restore-<time>)`,
    );
}

export function restoreFromGzip(
  gz: Uint8Array,
  databasePath: string,
  force: boolean,
): string | null {
  assertCanReplace(databasePath, force);
  let plain: Buffer;
  try {
    plain = gunzipSync(gz, { maxOutputLength: MAX_DATABASE_BYTES });
  } catch {
    throw new Error("the backup is not a valid .gz file");
  }
  // Same folder as the target, so the final rename is atomic.
  const dir = mkdtempSync(join(dirname(databasePath), ".restore-"));
  try {
    const staged = join(dir, "restored.db");
    writeFileSync(staged, plain, { mode: 0o600 });
    checkDatabase(staged);
    if (existsSync(databasePath)) assertNotInUse(databasePath);
    const base = `.before-restore-${new Date().toISOString().replace(/[-:.]/g, "")}`;
    let stamp = base;
    for (let n = 2; SUFFIXES.some((s) => existsSync(databasePath + s + stamp)); n++)
      stamp = `${base}-${n}`;
    const moved: string[] = [];
    try {
      for (const s of SUFFIXES)
        if (existsSync(databasePath + s)) {
          renameSync(databasePath + s, databasePath + s + stamp);
          moved.push(s);
        }
      renameSync(staged, databasePath);
    } catch (error) {
      for (const s of moved) renameSync(databasePath + s + stamp, databasePath + s);
      throw error;
    }
    return moved.length ? `${databasePath}${stamp}` : null;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function load(arg: string): Promise<Uint8Array> {
  if (existsSync(arg)) return readFileSync(arg);
  const c = loadBackupConfig();
  const key = arg.startsWith(c.prefix) ? arg : `${c.prefix}${arg}`;
  console.log(`downloading ${key} from ${c.s3.bucket}`);
  return getObject(c.s3, key);
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    const force = args.includes("--force");
    const [target, ...extra] = args.filter((a) => a !== "--force");
    if (!target || extra.length)
      throw new Error("usage: npm run restore -- <file.db.gz | object name> [--force]");
    const databasePath = loadEnv().DATABASE_PATH;
    assertCanReplace(databasePath, force);
    const gz = await load(target);
    const kept = restoreFromGzip(gz, databasePath, force);
    console.log(
      `restored ${basename(target)} into ${databasePath}${kept ? `; previous files kept as ${kept}*` : ""}. Start the server.`,
    );
  } catch (error) {
    console.error(`restore FAILED: ${(error as Error).message}`);
    process.exit(1);
  }
}
