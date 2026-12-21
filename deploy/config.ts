// Environment of the backup and restore commands, validated before anything runs.
import { isIPv4, isIPv6 } from "node:net";
import { z } from "zod";
import { loadEnv } from "../server/src/env.ts";
import type { S3Config } from "./s3.ts";

/** Loopback, or a private network address (an S3 server in the same Docker network, for example). */
const isPrivateHost = (h: string): boolean =>
  h === "localhost" ||
  h === "[::1]" ||
  (isIPv4(h) && /^(127|10)\.|^192\.168\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) ||
  (h.startsWith("[") && isIPv6(h.slice(1, -1)) && /^\[f[cd][0-9a-f]{2}:/i.test(h));

const Endpoint = z.url().refine((v) => {
  const { protocol, hostname, pathname } = new URL(v);
  return (
    (protocol === "https:" || (protocol === "http:" && isPrivateHost(hostname))) &&
    (pathname === "/" || pathname === "")
  );
}, "BACKUP_S3_ENDPOINT must be https://<host> with no path (plain http only for localhost or a private address)");

const BackupEnv = z.object({
  BACKUP_S3_ENDPOINT: Endpoint,
  BACKUP_S3_BUCKET: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
      "a bucket name (3-63 lowercase letters, digits, dots, dashes)",
    ),
  BACKUP_S3_ACCESS_KEY_ID: z.string().min(1),
  BACKUP_S3_SECRET_ACCESS_KEY: z.string().min(1),
  BACKUP_S3_REGION: z.string().min(1).default("auto"),
  BACKUP_PREFIX: z
    .string()
    .regex(/^[A-Za-z0-9._\-/]*$/, "letters, digits, dot, dash, underscore and slash only")
    .refine((v) => !v.split("/").includes(".."), "no '..' segment")
    .default(""),
});

export type BackupConfig = { s3: S3Config; prefix: string; databasePath: string };

/** Throws an Error that names every missing or bad variable (never their values). */
export function loadBackupConfig(
  source: Record<string, string | undefined> = process.env,
): BackupConfig {
  const set = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ""),
  );
  const r = BackupEnv.safeParse(set);
  if (!r.success) {
    const lines = r.error.issues.map((i) =>
      i.code === "invalid_type" && i.input === undefined
        ? `${i.path.join(".")}: missing, set it in the container environment`
        : `${i.path.join(".")}: ${i.message}`,
    );
    throw new Error(`Invalid backup settings:\n${lines.join("\n")}`);
  }
  const e = r.data;
  const prefix =
    e.BACKUP_PREFIX === "" || e.BACKUP_PREFIX.endsWith("/")
      ? e.BACKUP_PREFIX
      : `${e.BACKUP_PREFIX}/`;
  return {
    s3: {
      endpoint: e.BACKUP_S3_ENDPOINT,
      bucket: e.BACKUP_S3_BUCKET,
      accessKeyId: e.BACKUP_S3_ACCESS_KEY_ID,
      secretAccessKey: e.BACKUP_S3_SECRET_ACCESS_KEY,
      region: e.BACKUP_S3_REGION,
    },
    prefix,
    databasePath: loadEnv(source).DATABASE_PATH,
  };
}
