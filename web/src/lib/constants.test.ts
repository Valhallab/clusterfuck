import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_LIMITS } from "#shared/auth.ts";
import * as common from "#shared/common.ts";
import { ProjectState } from "#shared/projects.ts";
import { NewLinkKind, TicketSort } from "#shared/tickets.ts";
import * as mine from "./constants.ts";

const same = (a: readonly string[], b: readonly string[]) =>
  assert.deepEqual([...a].sort(), [...b].sort());

test("the values written again for the screens are those of the shared schemas", () => {
  same(mine.LIST_STATES, common.TICKET_STATES);
  assert.deepEqual(mine.STATES, common.TICKET_STATES);
  same(mine.OPEN_STATES, common.OPEN_STATES);
  assert.deepEqual([...mine.PRIORITIES].reverse(), common.PRIORITIES);
  same(mine.SORTS, TicketSort.options);
  same(mine.PROJECT_STATES, ProjectState.options);
  same(mine.LINK_KINDS, NewLinkKind.options);
  assert.deepEqual(mine.MAX, {
    title: common.LIMITS.title,
    markdown: common.LIMITS.markdown,
    comment: common.LIMITS.comment,
    answer: common.LIMITS.answer,
    search: common.LIMITS.search,
    spaceName: common.LIMITS.spaceName,
    labelName: common.LIMITS.labelName,
    labelDescription: common.LIMITS.labelDescription,
    projectName: common.LIMITS.projectName,
    projectSummary: common.LIMITS.projectSummary,
    milestoneName: common.LIMITS.milestoneName,
    milestoneDescription: common.LIMITS.milestoneDescription,
    actorName: common.LIMITS.actorName,
    attachmentTitle: common.LIMITS.attachmentTitle,
    url: common.LIMITS.url,
    email: AUTH_LIMITS.email,
    password: AUTH_LIMITS.passwordMax,
    factorName: AUTH_LIMITS.factorName,
  });
  assert.equal(mine.PASSWORD_MIN, AUTH_LIMITS.passwordMin);
});

test("identifiers are recognised like the server does", () => {
  // The schemas accept lower case and store capitals: the screens compare capitals.
  for (const text of ["NV", "N", "nv", "NV-1", "NV-0", "NV-123456789", "NV-1234567890", "P-NV-3"])
    for (const [form, schema] of [
      [mine.SPACE_KEY, common.SpaceKey],
      [mine.TICKET_KEY, common.TicketKey],
      [mine.PROJECT_KEY, common.ProjectKey],
    ] as const)
      assert.equal(form.test(text.toUpperCase()), schema.safeParse(text).success, text);
});
