// Operator commands, run where the database lives (inside the container):
//   npm run access -- enroll-link          single-use link creating the first account (none may exist)
//   npm run access -- reset-link <email>   single-use link resetting that account's access
// Both print a link valid 60 minutes. Nothing changes until it is used.
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { Email } from "#shared/auth.ts";
import { openDb } from "../db/db.ts";
import { loadEnv } from "../env.ts";
import {
  accountByEmail,
  createEnrollmentLink,
  enrollmentUrl,
  issueBootstrapLink,
} from "./accounts.ts";
import { authConfig } from "./config.ts";

const USAGE = "Usage: npm run access -- enroll-link | reset-link <email>";

function main(args: string[]): number {
  const [command, arg] = args;
  if (command !== "enroll-link" && command !== "reset-link") {
    console.error(USAGE);
    return 2;
  }
  const env = loadEnv();
  mkdirSync(dirname(env.DATABASE_PATH), { recursive: true });
  const db = openDb(env.DATABASE_PATH);
  const { origin } = authConfig(env);
  try {
    if (command === "enroll-link") {
      const link = issueBootstrapLink(db, origin);
      if (!link) {
        console.error("An account already exists: use reset-link <email> to reset its access.");
        return 1;
      }
      console.log(`Create the owner account within 60 minutes (single use): ${link}`);
      return 0;
    }
    const email = Email.safeParse(arg ?? "");
    const account = email.success ? accountByEmail(db, email.data) : undefined;
    if (!account) {
      console.error(`No active account with the e-mail "${arg ?? ""}". ${USAGE}`);
      return 1;
    }
    const { token } = createEnrollmentLink(db, account.id);
    console.log(
      `Reset the access of ${account.email} within 60 minutes (single use; new password, passkeys, code and recovery codes replace the old ones): ${enrollmentUrl(origin, token)}`,
    );
    return 0;
  } finally {
    db.close();
  }
}

process.exitCode = main(process.argv.slice(2));
