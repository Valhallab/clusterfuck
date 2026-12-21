import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { NOTICES, notices } from "./notices.ts";

it("the notices cover every package of the build", async () => {
  assert.ok(
    readFileSync(NOTICES, "utf8") === (await notices()),
    "THIRD_PARTY_NOTICES.md is out of date: run npm run notices and commit the file",
  );
});
