/** What to show for a failure: the dictionary's text for its code, never the server's English. */
import { en, type MessageKey } from "@/i18n/en.ts";
import type { Language, Translate } from "@/i18n/index.ts";
import { ApiError } from "./api.ts";
import { duration } from "./time.ts";

export type T = Translate<MessageKey> & { language: Language };

/** The person gave up (closed the confirmation window): nothing to report. */
export class Canceled extends Error {}

// Field names the server puts before the reason of an `invalid` refusal, and their names here.
const FIELDS: Record<string, MessageKey> = {
  title: "field.title",
  description: "field.description",
  agentNotes: "ticket.agentNotes",
  body: "field.comment",
  text: "field.answer",
  choice: "field.answer",
  name: "field.name",
  email: "field.email",
  password: "field.password",
  new: "field.newPassword",
  url: "field.url",
  project: "field.project",
  milestone: "field.milestone",
  parent: "field.parent",
  target: "field.ticket",
  labels: "field.labels",
  spaces: "nav.spaces",
  key: "space.key",
};

/** The text of a failure, in the language of the interface: what is wrong and what to do. */
export function errorText(t: T, error: unknown): string {
  if (!(error instanceof ApiError)) return t("error.unknown", { code: "client" });
  if (error.code === "rate_limited")
    return t("error.rate_limited", {
      time: duration(t.language, (error.retryAfter ?? 60) * 1000),
    });
  if (error.code === "invalid") {
    const field = FIELDS[/^(\w+)[:.]/.exec(error.message)?.[1] ?? ""];
    return field ? t("error.invalid.field", { field: t(field) }) : t("error.invalid");
  }
  // The field comes first when what it holds belongs to something else: a name, a prefix.
  if (error.code === "conflict" && /^\w+: /.test(error.message)) return t("error.taken");
  const key = `error.${error.code}`;
  return key in en ? t(key as MessageKey) : t("error.unknown", { code: error.code });
}
