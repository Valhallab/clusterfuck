import assert from "node:assert/strict";
import { test } from "node:test";
import { assertSameTexts } from "../../test/dictionaries.ts";
import { LABELS, PROJECTS, TICKETS } from "./data.ts";
import { en } from "./en.ts";
import { fr } from "./fr.ts";

test("the demonstration texts are complete in every language", () => {
  assertSameTexts({ en, fr });
});

test("every demonstration ticket has a title, and its labels exist", () => {
  const labels = new Set(Object.values(LABELS));
  for (const ticket of TICKETS) {
    assert.ok(`ticket.${ticket.id}` in en, ticket.id);
    for (const label of ticket.labels) assert.ok(labels.has(label), ticket.id);
  }
  assert.ok(PROJECTS.length > 0);
});
