// npm run backup: consistent copy of the database, checked, compressed, uploaded, verified.
// Exit 0 only when the object is in the storage with the expected size.
import { createReadStream, createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { type BackupConfig, loadBackupConfig } from "./config.ts";
import { headObject, putObject } from "./s3.ts";
import { checkDatabase, snapshotDatabase } from "./snapshot.ts";

/** `clusterfuck-2026-12-21T030000Z.db.gz` (UTC). */
export const backupName = (now: Date): string =>
  `clusterfuck-${now
    .toISOString()
    .replace(/[-:]|\.\d{3}/g, "")
    .replace(/^(\d{4})(\d{2})(\d{2})/, "$1-$2-$3")}.db.gz`;

export async function runBackup(
  cfg: BackupConfig,
  now = new Date(),
): Promise<{ key: string; bytes: number }> {
  // Scratch space next to the database (the volume), not in /tmp, which is memory in the container.
  const dir = mkdtempSync(join(dirname(cfg.databasePath), ".backup-"));
  try {
    const copy = join(dir, "copy.db");
    snapshotDatabase(cfg.databasePath, copy);
    checkDatabase(copy);
    const zipped = join(dir, "copy.db.gz");
    await pipeline(createReadStream(copy), createGzip({ level: 9 }), createWriteStream(zipped));
    const body = readFileSync(zipped);
    const key = `${cfg.prefix}${backupName(now)}`;
    await putObject(cfg.s3, key, body);
    const stored = await headObject(cfg.s3, key);
    if (stored !== body.length)
      throw new Error(
        `stored object has ${stored} bytes, expected ${body.length}: upload is not trustworthy`,
      );
    return { key, bytes: body.length };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    const cfg = loadBackupConfig();
    const { key, bytes } = await runBackup(cfg);
    console.log(`backup ok: ${key} (${bytes} bytes) in ${cfg.s3.bucket}`);
  } catch (error) {
    console.error(`backup FAILED: ${(error as Error).message}`);
    process.exit(1);
  }
}
