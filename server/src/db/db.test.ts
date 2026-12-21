import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { Db, migrate, openDb } from "./db.ts";

const TMP = join(import.meta.dirname, "../../../.tmp/db-test");

describe("migrations", () => {
  it("apply on an empty database, then do nothing on an up-to-date one", () => {
    const db = new Db(":memory:");
    const first = migrate(db);
    assert.ok(first.includes("0001_init.sql"));
    assert.deepEqual(migrate(db), []);
    assert.equal(
      db.get<{ n: number }>("SELECT count(*) AS n FROM schema_migrations")?.n,
      first.length,
    );
  });

  it("run each file in a transaction: a failing file leaves nothing behind", () => {
    const dir = join(TMP, "bad");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "0001_ok.sql"), "CREATE TABLE a (x INTEGER);");
    writeFileSync(
      join(dir, "0002_bad.sql"),
      "CREATE TABLE b (x INTEGER); INSERT INTO nowhere VALUES (1);",
    );
    const db = new Db(":memory:");
    assert.throws(() => migrate(db, dir), /no such table: nowhere/);
    assert.ok(db.get("SELECT 1 FROM sqlite_master WHERE name = 'a'"));
    assert.equal(db.get("SELECT 1 FROM sqlite_master WHERE name = 'b'"), undefined);
    assert.deepEqual(
      db.all<{ name: string }>("SELECT name FROM schema_migrations").map((r) => r.name),
      ["0001_ok.sql"],
    );
    writeFileSync(join(dir, "bad-name.sql"), "");
    assert.throws(() => migrate(new Db(":memory:"), dir), /Bad migration file name/);
    rmSync(dir, { recursive: true, force: true });
  });

  it("open a file database in WAL mode with foreign keys on", () => {
    mkdirSync(TMP, { recursive: true });
    const path = join(TMP, "wal.db");
    rmSync(path, { force: true });
    const db = openDb(path);
    assert.equal(db.get<{ journal_mode: string }>("PRAGMA journal_mode")?.journal_mode, "wal");
    assert.equal(db.get<{ foreign_keys: number }>("PRAGMA foreign_keys")?.foreign_keys, 1);
    db.close();
    const again = openDb(path);
    again.close();
    for (const f of ["", "-wal", "-shm"]) rmSync(path + f, { force: true });
  });
});

describe("transactions", () => {
  it("roll back the inner savepoint only, or everything from the outer level", () => {
    const db = new Db(":memory:");
    db.raw.exec("CREATE TABLE t (x INTEGER)");
    db.tx(() => {
      db.run("INSERT INTO t VALUES (1)");
      assert.throws(() =>
        db.tx(() => {
          db.run("INSERT INTO t VALUES (2)");
          throw new Error("inner");
        }),
      );
      db.run("INSERT INTO t VALUES (3)");
    });
    assert.deepEqual(
      db.all<{ x: number }>("SELECT x FROM t ORDER BY x").map((r) => r.x),
      [1, 3],
    );
    assert.throws(() =>
      db.tx(() => {
        db.run("INSERT INTO t VALUES (4)");
        throw new Error("outer");
      }),
    );
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM t")?.n, 2);
  });

  it("keep working after a commit that fails", () => {
    const db = new Db(":memory:");
    db.raw.exec(
      `CREATE TABLE p (id INTEGER PRIMARY KEY);
       CREATE TABLE c (p INTEGER REFERENCES p(id) DEFERRABLE INITIALLY DEFERRED)`,
    );
    // Checked at COMMIT only: the function succeeds, its commit does not.
    assert.throws(() => db.tx(() => db.run("INSERT INTO c VALUES (1)")), /FOREIGN KEY/);
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM c")?.n, 0);
    db.tx(() => db.run("INSERT INTO p VALUES (1)"));
    db.tx(() => db.tx(() => db.run("INSERT INTO c VALUES (1)")));
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM c")?.n, 1);
  });

  it("report the first error when SQLite already ended the transaction", () => {
    const db = new Db(":memory:");
    db.raw.exec("CREATE TABLE t (x INTEGER)");
    // What a full disk does: the transaction is gone before the error reaches us.
    assert.throws(
      () =>
        db.tx(() => {
          db.raw.exec("ROLLBACK");
          throw new Error("first");
        }),
      /first/,
    );
    db.tx(() => db.run("INSERT INTO t VALUES (1)"));
    assert.equal(db.get<{ n: number }>("SELECT count(*) AS n FROM t")?.n, 1);
  });
});
