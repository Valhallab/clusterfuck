import { argon2, randomBytes } from "node:crypto";
import { authError } from "./errors.ts";
import { sameBytes } from "./secrets.ts";

/** OWASP baseline for Argon2id: 19 MiB, 2 passes, 1 lane (about 30 ms here). */
const PARAMS = { memory: 19_456, passes: 2, parallelism: 1 } as const;
const TAG_BYTES = 32;
/** At most this many hashes run at once (19 MiB each), and this many wait; beyond: 503 busy. */
const MAX_RUNNING = 2;
const MAX_WAITING = 32;

let running = 0;
const waiting: (() => void)[] = [];

/** Counts every verification, so tests can prove unknown e-mails cost the same work. */
export const passwordWork = { verifications: 0 };

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (running >= MAX_RUNNING) {
    if (waiting.length >= MAX_WAITING) throw authError.busy();
    await new Promise<void>((resolve) => waiting.push(resolve));
  } else running++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else running--;
  }
}

function derive(
  password: string,
  salt: Buffer,
  p: { memory: number; passes: number; parallelism: number },
) {
  return withSlot(
    () =>
      new Promise<Buffer>((resolve, reject) =>
        argon2(
          "argon2id",
          { message: password, nonce: salt, tagLength: TAG_BYTES, ...p },
          (error, key) => (error ? reject(error) : resolve(key)),
        ),
      ),
  );
}

const b64 = (b: Buffer) => b.toString("base64").replace(/=+$/, "");

/** Argon2id PHC string: $argon2id$v=19$m=…,t=…,p=…$salt$hash */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, PARAMS);
  const { memory: m, passes: t, parallelism: p } = PARAMS;
  return `$argon2id$v=19$m=${m},t=${t},p=${p}$${b64(salt)}$${b64(key)}`;
}

const PHC = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

/** Checks a password against a stored PHC string, in constant time over the derived key. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  passwordWork.verifications++;
  const m = PHC.exec(stored);
  if (!m) return false;
  const expected = Buffer.from(m[5] as string, "base64");
  const key = await derive(password, Buffer.from(m[4] as string, "base64"), {
    memory: Number(m[1]),
    passes: Number(m[2]),
    parallelism: Number(m[3]),
  });
  return sameBytes(key, expected);
}

let dummy: Promise<string> | undefined;
/** A real hash of a random password: unknown e-mails are checked against it (same work, same time). */
export const dummyHash = (): Promise<string> => {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  return dummy;
};
