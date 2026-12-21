import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { serve } from "@hono/node-server";
import { createApp, startModules } from "./app.ts";
import { openDb } from "./db/db.ts";
import { type Env, loadEnv } from "./env.ts";
import { VERSION } from "./version.ts";

// Refuses to start on a bad environment (including DEV_TOKEN in production).
let env: Env;
try {
  env = loadEnv();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}
mkdirSync(dirname(env.DATABASE_PATH), { recursive: true });
const db = openDb(env.DATABASE_PATH);
const app = createApp({ db, env });
startModules({ db, env });

const server = serve({ fetch: app.fetch, hostname: env.HOST, port: env.PORT }, (info) => {
  console.log(
    `clusterfuck ${VERSION} (${env.NODE_ENV}) on http://${info.address}:${info.port}, database ${env.DATABASE_PATH}${env.DEV_TOKEN ? ", development token enabled" : ""}`,
  );
});

/** Lets requests in flight finish, then cuts what is left so a stop stays under Docker's 10 s. */
function stop(): void {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => {
    if ("closeAllConnections" in server) server.closeAllConnections();
  }, 3000).unref();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
