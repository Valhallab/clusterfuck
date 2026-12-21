import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";
import { gzipSync } from "node:zlib";
import { backupName, runBackup } from "./backup.ts";
import { loadBackupConfig } from "./config.ts";
import { restoreFromGzip } from "./restore.ts";
import { authorization, getObject, signRequest } from "./s3.ts";
import { checkDatabase, snapshotDatabase } from "./snapshot.ts";

const WORK = join(import.meta.dirname, "../.tmp");
mkdirSync(WORK, { recursive: true });
const dir = mkdtempSync(join(WORK, "deploy-"));
after(() => rmSync(dir, { recursive: true, force: true }));

/** A database shaped like ours, with invented tickets. */
function novaDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("CREATE TABLE schema_migrations (name TEXT PRIMARY KEY) STRICT");
  db.exec("CREATE TABLE tickets (id TEXT PRIMARY KEY, title TEXT) STRICT");
  db.exec("INSERT INTO tickets VALUES ('NV-1', 'Nova launch'), ('NV-2', 'Nova docs')");
  return db;
}

describe("SigV4", () => {
  it("matches the AWS documentation example (GET Object with Range)", () => {
    const headers = {
      host: "examplebucket.s3.amazonaws.com",
      range: "bytes=0-9",
      "x-amz-content-sha256": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "x-amz-date": "20130524T000000Z",
    };
    const auth = authorization(
      {
        accessKeyId: "AKIAIOSFODNN7EXAMPLE",
        secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY",
        region: "us-east-1",
      },
      "GET",
      "/test.txt",
      headers,
      headers["x-amz-content-sha256"],
      headers["x-amz-date"],
    );
    assert.match(
      auth,
      /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/,
    );
    assert.match(auth, /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,/);
  });

  it("encodes object names segment by segment", () => {
    const cfg = {
      endpoint: "https://s3.example.com",
      bucket: "nova-backups",
      accessKeyId: "k",
      secretAccessKey: "s",
      region: "auto",
    };
    const { url } = signRequest(cfg, "PUT", "dir/a b(1).db.gz", "x", new Date(0));
    assert.equal(url, "https://s3.example.com/nova-backups/dir/a%20b%281%29.db.gz");
  });
});

describe("settings", () => {
  const ok = {
    BACKUP_S3_ENDPOINT: "https://s3.example.com",
    BACKUP_S3_BUCKET: "nova-backups",
    BACKUP_S3_ACCESS_KEY_ID: "id",
    BACKUP_S3_SECRET_ACCESS_KEY: "secret-value",
    DATABASE_PATH: "/data/x.db",
  };
  it("applies defaults and normalises the prefix", () => {
    const c = loadBackupConfig({ ...ok, BACKUP_PREFIX: "tickets" });
    assert.equal(c.s3.region, "auto");
    assert.equal(c.prefix, "tickets/");
    assert.equal(loadBackupConfig(ok).prefix, "");
  });
  it("names every missing variable and never prints a value", () => {
    assert.throws(
      () =>
        loadBackupConfig({
          BACKUP_S3_SECRET_ACCESS_KEY: "secret-value",
          BACKUP_S3_ENDPOINT: "ftp://nope",
        }),
      (e: Error) =>
        /BACKUP_S3_BUCKET: missing/.test(e.message) &&
        /BACKUP_S3_ACCESS_KEY_ID: missing/.test(e.message) &&
        /BACKUP_S3_ENDPOINT/.test(e.message) &&
        !e.message.includes("secret-value"),
    );
  });
  it("refuses plain http to a public host and a path in the endpoint", () => {
    assert.throws(
      () => loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "http://s3.example.com" }),
      /BACKUP_S3_ENDPOINT/,
    );
    assert.throws(
      () => loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "http://[2001:db8::1]:9000" }),
      /BACKUP_S3_ENDPOINT/,
    );
    for (const host of [
      "10.evil.com",
      "127.0.0.1.evil.com",
      "192.168.1.1.evil.com",
      "172.16.evil.com",
    ])
      assert.throws(
        () => loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: `http://${host}:9000` }),
        /BACKUP_S3_ENDPOINT/,
      );
    assert.throws(
      () => loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "http://minio:9000" }),
      /BACKUP_S3_ENDPOINT/,
    );
    assert.throws(
      () => loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "https://s3.example.com/bucket" }),
      /BACKUP_S3_ENDPOINT/,
    );
    loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "http://127.0.0.1:9000" });
    loadBackupConfig({ ...ok, BACKUP_S3_ENDPOINT: "http://10.0.0.5:9000" });
  });
  it("refuses a prefix that climbs up", () => {
    assert.throws(() => loadBackupConfig({ ...ok, BACKUP_PREFIX: "a/../b" }), /BACKUP_PREFIX/);
  });
});

describe("snapshot", () => {
  it("copies a database in use, with the data still in its -wal file", () => {
    const path = join(dir, "live.db");
    const db = novaDb(path);
    db.exec("PRAGMA wal_autocheckpoint = 0");
    db.exec("INSERT INTO tickets VALUES ('NV-3', 'Only in the log')");
    assert.ok(existsSync(`${path}-wal`), "the write sits in the WAL");
    const copy = join(dir, "live-copy.db");
    snapshotDatabase(path, copy);
    db.close();
    checkDatabase(copy);
    const c = new DatabaseSync(copy, { readOnly: true });
    assert.equal((c.prepare("SELECT count(*) AS n FROM tickets").get() as { n: number }).n, 3);
    c.close();
  });
  it("refuses a missing database and a file that is not one", () => {
    assert.throws(() => snapshotDatabase(join(dir, "nope.db"), join(dir, "x.db")), /no database/);
    const junk = join(dir, "junk.db");
    writeFileSync(junk, "this is not sqlite, just some text".repeat(20));
    assert.throws(() => checkDatabase(junk));
  });
  it("refuses a database of another application", () => {
    const other = join(dir, "other.db");
    const o = new DatabaseSync(other);
    o.exec("CREATE TABLE t (a)");
    o.close();
    assert.throws(() => checkDatabase(other), /not a Clusterfuck database/);
  });
});

/** A tiny S3: one bucket in memory, checks the Authorization header's shape and the payload hash. */
describe("backup and restore against a local storage", () => {
  const objects = new Map<string, Buffer>();
  let failWith = 0;
  let server: ReturnType<typeof createServer>;
  let endpoint = "";
  before(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c) => chunks.push(c));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        const auth = req.headers.authorization ?? "";
        const claimed = req.headers["x-amz-content-sha256"];
        const real = createHash("sha256").update(body).digest("hex");
        if (!/^AWS4-HMAC-SHA256 Credential=id\//.test(auth) || claimed !== real) {
          res.writeHead(403).end("<Error><Code>SignatureDoesNotMatch</Code></Error>");
          return;
        }
        if (failWith) {
          res.writeHead(failWith).end("<Error><Code>Boom</Code></Error>");
          return;
        }
        const key = decodeURIComponent(req.url ?? "");
        if (req.method === "PUT") {
          objects.set(key, body);
          res.writeHead(200).end();
        } else if (objects.has(key)) {
          const o = objects.get(key) as Buffer;
          res.writeHead(200, { "content-length": o.length });
          res.end(req.method === "HEAD" ? undefined : o);
        } else res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    endpoint = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  after(() => server.close());

  const env = (databasePath: string) => ({
    BACKUP_S3_ENDPOINT: endpoint,
    BACKUP_S3_BUCKET: "nova-backups",
    BACKUP_S3_ACCESS_KEY_ID: "id",
    BACKUP_S3_SECRET_ACCESS_KEY: "the-secret",
    BACKUP_PREFIX: "tickets",
    DATABASE_PATH: databasePath,
  });

  it("names objects by UTC date", () => {
    assert.equal(
      backupName(new Date("2026-12-21T03:00:00.000Z")),
      "clusterfuck-2026-12-21T030000Z.db.gz",
    );
  });

  it("backs up, then restores into an empty place and finds the tickets", async () => {
    const live = join(dir, "s3-live.db");
    novaDb(live).close();
    const { key, bytes } = await runBackup(
      loadBackupConfig(env(live)),
      new Date("2026-12-21T03:00:00Z"),
    );
    assert.equal(key, "tickets/clusterfuck-2026-12-21T030000Z.db.gz");
    assert.equal(objects.get(`/nova-backups/${key}`)?.length, bytes);
    const gz = await getObject(loadBackupConfig(env(live)).s3, key);
    const target = join(dir, "restored", "clusterfuck.db");
    mkdirSync(join(dir, "restored"));
    assert.equal(restoreFromGzip(gz, target, false), null);
    const r = new DatabaseSync(target, { readOnly: true });
    assert.deepEqual(
      (r.prepare("SELECT id FROM tickets ORDER BY id").all() as { id: string }[]).map((t) => t.id),
      ["NV-1", "NV-2"],
    );
    r.close();
  });

  it("fails loudly: bad credentials, storage down, missing database", async () => {
    const live = join(dir, "s3-live.db");
    await assert.rejects(
      runBackup(loadBackupConfig({ ...env(live), BACKUP_S3_ACCESS_KEY_ID: "other" })),
      /storage answered 403.*access key/,
    );
    failWith = 500;
    await assert.rejects(
      runBackup(loadBackupConfig(env(live))),
      (e: Error) => /storage answered 500/.test(e.message) && !e.message.includes("the-secret"),
    );
    failWith = 0;
    await assert.rejects(
      runBackup(loadBackupConfig({ ...env(live), BACKUP_S3_ENDPOINT: "http://127.0.0.1:1" })),
      /storage unreachable/,
    );
    await assert.rejects(runBackup(loadBackupConfig(env(join(dir, "missing.db")))), /no database/);
  });
});

describe("restore", () => {
  const gzOf = (path: string) => gzipSync(readFileSync(path));
  it("refuses to overwrite without --force, then keeps the old files", () => {
    const src = join(dir, "src.db");
    novaDb(src).close();
    const gz = gzOf(src);
    const target = join(dir, "place.db");
    writeFileSync(target, "old");
    assert.throws(() => restoreFromGzip(gz, target, false), /already exists.*--force/);
    assert.equal(readFileSync(target, "utf8"), "old");
    const kept = restoreFromGzip(gz, target, true);
    assert.match(kept ?? "", /\.before-restore-\d{8}T\d{9}Z(-\d+)?$/);
    assert.equal(readFileSync(kept as string, "utf8"), "old");
    checkDatabase(target);
  });
  it("refuses during a write, and keeps every earlier copy", () => {
    const src = join(dir, "src3.db");
    novaDb(src).close();
    const gz = gzOf(src);
    const target = join(dir, "busy.db");
    const live = novaDb(target);
    live.exec("BEGIN IMMEDIATE");
    assert.throws(() => restoreFromGzip(gz, target, true), /in use/);
    live.exec("ROLLBACK");
    live.close();
    restoreFromGzip(gz, target, true);
    restoreFromGzip(gz, target, true);
    const copies = readdirSync(dir).filter((n) => n.startsWith("busy.db.before-restore-"));
    assert.equal(copies.length, 2, "the second restore must not overwrite the first copy");
  });
  it("drops a stale -wal so it cannot corrupt the restored file", () => {
    const src = join(dir, "src2.db");
    novaDb(src).close();
    const target = join(dir, "wal.db");
    novaDb(target).close();
    writeFileSync(`${target}-wal`, "stale log");
    restoreFromGzip(gzOf(src), target, true);
    assert.equal(existsSync(`${target}-wal`), false);
    checkDatabase(target);
  });
  it("rejects a damaged or foreign backup and leaves the database alone", () => {
    const target = join(dir, "safe.db");
    writeFileSync(target, "precious");
    assert.throws(() => restoreFromGzip(Buffer.from("not gzip"), target, true), /not a valid .gz/);
    assert.throws(() =>
      restoreFromGzip(gzipSync("not sqlite at all, only text".repeat(50)), target, true),
    );
    assert.equal(readFileSync(target, "utf8"), "precious");
  });
});
