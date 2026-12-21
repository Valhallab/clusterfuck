// npm run import:linear -- <export folder> [options]; docs/linear-import.md describes them.
// Reads only the given folder, opens no network connection, writes the database and a JSON report.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { openDb } from "../db/db.ts";
import { loadEnv } from "../env.ts";
import { contentHash, importLinear, readExport } from "./linear.ts";

const USAGE = `Usage: npm run import:linear -- <export folder> [--db <file>] [--report <file>]
  [--decision-label <name>] [--decision-question <text>]`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    db: { type: "string" },
    report: { type: "string" },
    "decision-label": { type: "string" },
    "decision-question": { type: "string" },
  },
});
const dir = positionals[0];
if (!dir) {
  console.error(USAGE);
  process.exit(2);
}
const dbPath = resolve(values.db ?? loadEnv().DATABASE_PATH);
const reportPath = resolve(values.report ?? `${dbPath}.import-report.json`);

const data = readExport(resolve(dir));
mkdirSync(dirname(dbPath), { recursive: true });
const db = openDb(dbPath);
const before = contentHash(db);
const started = performance.now();
const report = importLinear(db, data, {
  decisionLabel: values["decision-label"],
  decisionQuestion: values["decision-question"],
});
const ms = Math.round(performance.now() - started);
const after = contentHash(db);
db.close();

const written = Object.values(report.changes).reduce((a, b) => a + b, 0);
const full = { ...report, durationMs: ms, unchanged: before === after, contentHash: after };
writeFileSync(reportPath, `${JSON.stringify(full, null, 2)}\n`);

const l = report.links;
console.log(
  [
    `Import into ${dbPath} (${ms} ms)`,
    `tickets ${report.tickets.total} ${JSON.stringify(report.tickets.bySpace)}, highest ${JSON.stringify(report.tickets.maxNumber)}, archived ${report.tickets.archived}, sub-tickets ${report.tickets.subTickets}`,
    `projects ${report.projects}, milestones ${report.milestones}, labels ${report.labels}`,
    `links blocks ${l.blocks}, related ${l.related}, duplicate ${l.duplicate} (one side only: ${JSON.stringify(l.seenOnOneSideOnly)})`,
    `comments tickets ${report.comments.tickets}, projects ${report.comments.projects}; attachments ${report.attachments}; requests opened ${report.requestsCreated}`,
    `activity ${JSON.stringify(report.activity)}`,
    `notes split ${report.notes.split}, without block ${report.notes.withoutBlock}, unsplit ${report.notes.unsplit.length}, extra blocks ${report.notes.extraBlocks.length}, text after block ${report.notes.textAfterBlock.length}`,
    `Linear addresses left ${report.linearUrlsLeft.count}; ignored ${report.ignored.length}; not in export ${report.notInExport.length}`,
    `rows written ${written} ${JSON.stringify(report.changes)}; content ${before === after ? "unchanged" : "changed"}`,
    `report ${reportPath}`,
  ].join("\n"),
);
