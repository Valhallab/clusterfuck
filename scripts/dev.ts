// Development: the server (restarts on change) and Vite (hot reload, proxies the server paths).
// Ports: PORT (server, default 4610) and VITE_PORT (default PORT + 1), the one to open in a browser.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

/** A random secret kept in data/: authenticator codes survive a restart of the server. */
function devSecret(): string {
  const file = "data/dev-auth-secret";
  if (!existsSync(file)) {
    mkdirSync("data", { recursive: true });
    writeFileSync(file, randomBytes(32).toString("base64"), { mode: 0o600 });
  }
  return readFileSync(file, "utf8");
}

const port = Number(process.env.PORT || 4610);
const vitePort = Number(process.env.VITE_PORT || port + 1);
const env = {
  ...process.env,
  PORT: String(port),
  VITE_PORT: String(vitePort),
  // The pages come from Vite: links, passkeys and the cross-site check go by its address.
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN || `http://localhost:${vitePort}`,
  AUTH_SECRET: process.env.AUTH_SECRET || devSecret(),
};
const children = [
  spawn(process.execPath, ["--watch-path=server", "--watch-path=shared", "server/src/main.ts"], {
    stdio: "inherit",
    env,
  }),
  spawn(process.execPath, ["node_modules/vite/bin/vite.js"], { stdio: "inherit", env }),
];
const stop = () => {
  for (const c of children) c.kill("SIGTERM");
};
for (const c of children)
  c.on("exit", (code) => {
    stop();
    process.exitCode = code ?? 0;
  });
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
