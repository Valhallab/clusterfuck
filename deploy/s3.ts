// Minimal S3 client (path-style, AWS Signature Version 4): put, get and head one object.
// Enough for any S3-compatible storage (R2, MinIO, Backblaze, AWS). No dependency.
import { createHash, createHmac } from "node:crypto";

export type S3Config = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
};

const sha256 = (data: string | Uint8Array): string =>
  createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Uint8Array, data: string): Buffer =>
  createHmac("sha256", key).update(data).digest();

/** RFC 3986 encoding of one path segment, as SigV4 requires (`encodeURIComponent` leaves `!'()*`). */
const encodeSegment = (s: string): string =>
  encodeURIComponent(s).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/** `20261221T030000Z` from a date. */
export const amzDate = (now: Date): string => now.toISOString().replace(/[-:]|\.\d{3}/g, "");

/**
 * The `Authorization` header value for a request without query string. `headers` are the
 * headers to sign (lower-case names); `payloadHash` is the hex SHA-256 of the body.
 */
export function authorization(
  cfg: Pick<S3Config, "accessKeyId" | "secretAccessKey" | "region">,
  method: string,
  path: string,
  headers: Record<string, string>,
  payloadHash: string,
  date: string,
): string {
  const day = date.slice(0, 8);
  const names = Object.keys(headers).sort();
  const canonical = [
    method,
    path,
    "",
    names.map((n) => `${n}:${headers[n]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const scope = `${day}/${cfg.region}/s3/aws4_request`;
  const toSign = ["AWS4-HMAC-SHA256", date, scope, sha256(canonical)].join("\n");
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${cfg.secretAccessKey}`, day), cfg.region), "s3"),
    "aws4_request",
  );
  const signature = createHmac("sha256", signingKey).update(toSign).digest("hex");
  return `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${scope}, SignedHeaders=${names.join(";")}, Signature=${signature}`;
}

/** Signs a request on `key`: the URL to call and the headers to send. */
export function signRequest(
  cfg: S3Config,
  method: string,
  key: string,
  payloadHash: string,
  now: Date,
): { url: string; headers: Record<string, string> } {
  const base = new URL(cfg.endpoint);
  const path = `${base.pathname.replace(/\/+$/, "")}/${[cfg.bucket, ...key.split("/")].map(encodeSegment).join("/")}`;
  const date = amzDate(now);
  const headers: Record<string, string> = {
    host: base.host,
    "x-amz-content-sha256": payloadHash,
    "x-amz-date": date,
  };
  headers.authorization = authorization(cfg, method, path, headers, payloadHash, date);
  return { url: `${base.origin}${path}`, headers };
}

/** Error text never carries the request headers, so no credential can leak into a log. */
async function send(
  cfg: S3Config,
  method: "PUT" | "GET" | "HEAD",
  key: string,
  body?: Uint8Array,
): Promise<Response> {
  const { url, headers } = signRequest(cfg, method, key, sha256(body ?? ""), new Date());
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers,
      body,
      redirect: "error",
      signal: AbortSignal.timeout(120_000),
    });
  } catch (error) {
    const cause = (
      error as { cause?: { code?: string; message?: string; errors?: { code?: string }[] } }
    ).cause;
    const reason =
      cause?.code ?? cause?.errors?.[0]?.code ?? cause?.message ?? (error as Error).name;
    throw new Error(
      `storage unreachable at ${new URL(cfg.endpoint).host} (${reason}): check BACKUP_S3_ENDPOINT`,
    );
  }
  if (!res.ok) {
    const body = await res.text();
    const message =
      /<Message>([^<]*)<\/Message>/.exec(body)?.[1] ?? /<Code>([^<]*)<\/Code>/.exec(body)?.[1];
    const detail = message?.slice(0, 200) ?? "";
    const hint =
      res.status === 403
        ? " (check the access key, the secret and BACKUP_S3_REGION)"
        : res.status === 404
          ? " (not found: check the bucket name and the object name)"
          : "";
    throw new Error(
      `storage answered ${res.status} to ${method} ${key}${hint}${detail && method !== "HEAD" ? `: ${detail}` : ""}`,
    );
  }
  return res;
}

export async function putObject(cfg: S3Config, key: string, body: Uint8Array): Promise<void> {
  await send(cfg, "PUT", key, body);
}

export async function getObject(cfg: S3Config, key: string): Promise<Uint8Array> {
  return new Uint8Array(await (await send(cfg, "GET", key)).arrayBuffer());
}

/** Size in bytes of an object, or throws if it does not exist. */
export async function headObject(cfg: S3Config, key: string): Promise<number> {
  const length = (await send(cfg, "HEAD", key)).headers.get("content-length");
  if (length === null) throw new Error(`storage gave no size for ${key}`);
  return Number(length);
}
