// npm run demo: fills an unused database (DATABASE_PATH) with an invented studio, to try the
// application. It refuses a database that already holds anything, before changing it.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Db, migrate } from "../db/db.ts";
import { loadEnv } from "../env.ts";
import { isUnused, seedDemo } from "./seed.ts";

const path = loadEnv().DATABASE_PATH;
mkdirSync(dirname(path), { recursive: true });
const db = new Db(path);
try {
  if (isUnused(db)) {
    migrate(db);
    const { tickets, projects } = seedDemo(db);
    console.log(`${path}: ${tickets} tickets in ${projects} projects, all invented.
Now start the server: it prints a link to create your account.`);
  } else {
    console.error(
      `${path} is already in use: nothing was changed. The demonstration needs a new database, for example DATABASE_PATH=data/demo.db (give the same one to the server).`,
    );
    process.exitCode = 1;
  }
} finally {
  db.close();
}
