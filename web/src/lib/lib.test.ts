import assert from "node:assert/strict";
import { test } from "node:test";
import { AUTH_ERROR_CODES } from "#shared/auth.ts";
import { ERROR_CODES } from "#shared/common.ts";
import { type Language, MESSAGES, translator } from "@/i18n/index.ts";
import { ApiError, apiPath } from "./api.ts";
import { readAgent } from "./device.ts";
import { errorText, type T } from "./errors.ts";
import {
  DEFAULT_FILTERS,
  type Filters,
  readFilters,
  ticketsPath,
  writeFilters,
} from "./filters.ts";
import { accentColor, accentName } from "./preferences.ts";
import { ago, compact, duration, shortDay } from "./time.ts";
import { completeAddress, safeHref, safeNext } from "./url.ts";
import { fromBase64url, toBase64url } from "./webauthn.ts";

const texts = (language: Language) =>
  Object.assign(translator(MESSAGES, language).t, { language }) as T;

test("every code the server may give has its own text, never the server's English", () => {
  for (const language of ["en", "fr"] as const) {
    const t = texts(language);
    const codes = [...AUTH_ERROR_CODES, ...ERROR_CODES, "too_large", "internal", "offline"];
    const seen = new Map<string, string>();
    for (const code of [...codes, "passkey_canceled", "passkey_unsupported"]) {
      const text = errorText(t, new ApiError(code, "server words", 400, 90));
      assert.doesNotMatch(text, /server words|[{}]/, code);
      assert.notEqual(text, errorText(t, new ApiError("brand_new", "")), code);
      assert.equal(seen.get(text), undefined, `${code} and ${seen.get(text)}`);
      seen.set(text, code);
    }
  }
  const t = texts("en");
  assert.match(errorText(t, new ApiError("brand_new", "server words")), /brand_new/);
  assert.match(errorText(t, new ApiError("conflict", "name: taken")), /Already used/);
  assert.match(errorText(t, new ApiError("conflict", "NV-1 and NV-2")), /changed meanwhile/);
  assert.match(errorText(t, new ApiError("rate_limited", "", 429, 90)), /1 min/);
  assert.match(errorText(t, new ApiError("invalid", "title: must not be empty")), /title/i);
  assert.match(errorText(t, new TypeError("x")), /client/);
});

test("filters: an address and back, the default view has a bare address", () => {
  const filters: Filters = {
    space: ["NV", "LAB"],
    state: ["in_progress", "done"],
    priority: ["urgent", "none"],
    project: "P-NV-3",
    label: ["To decide", "Bug & co"],
    text: "menu é",
    sort: "priority",
  };
  assert.deepEqual(readFilters(new URLSearchParams(writeFilters(filters).toString())), filters);
  assert.equal(writeFilters(DEFAULT_FILTERS).toString(), "");
  assert.deepEqual(readFilters(new URLSearchParams()), DEFAULT_FILTERS);
  assert.equal(ticketsPath({ space: ["NV"] }), "/tickets?space=NV");
  const all = readFilters(new URLSearchParams("state=all"));
  assert.equal(all.state.length, 7);
  assert.equal(writeFilters(all).toString(), "state=all");
});

test("filters: what the address says wrong is ignored", () => {
  const read = readFilters(
    new URLSearchParams("space=nv&space=%3Cx&state=nope&priority=high&project=3&sort=size&label="),
  );
  assert.deepEqual(read, { ...DEFAULT_FILTERS, space: ["NV"], priority: ["high"] });
});

test("API paths repeat the lists and leave the empty values out", () => {
  assert.equal(
    apiPath("/tickets", { state: ["todo", "done"], text: "", cursor: null, limit: 5 }),
    "/api/v1/tickets?state=todo&state=done&limit=5",
  );
  assert.equal(apiPath("/spaces"), "/api/v1/spaces");
});

test("addresses: completed when typed short, refused when not a secure web address", () => {
  assert.deepEqual(completeAddress(" nova.example/a "), { url: "https://nova.example/a" });
  assert.deepEqual(completeAddress("https://nova.example"), { url: "https://nova.example/" });
  assert.deepEqual(completeAddress("nova.example:8443/x"), { url: "https://nova.example:8443/x" });
  assert.deepEqual(completeAddress("http://nova.example"), { problem: "insecure" });
  for (const text of [
    "",
    "nova",
    "javascript:alert(1)",
    "ftp://nova.example",
    "a b.example",
    "u:p@nova.example",
  ])
    assert.deepEqual(completeAddress(text), { problem: "invalid" }, text);
  assert.equal(safeHref("javascript:alert(1)"), null);
  // The name before the @ would pass for the site.
  assert.equal(safeHref("https://nova.example@other.example"), null);
  assert.equal(safeHref("mailto:camille@nova.example"), "mailto:camille@nova.example");
  assert.equal(safeHref("https://nova.example"), "https://nova.example/");
});

test("after signing in, only a page of this application", () => {
  assert.equal(safeNext("/tickets?space=NV#x"), "/tickets?space=NV#x");
  for (const next of [
    null,
    "",
    "https://nova.example",
    "//nova.example",
    "/\\nova.example",
    "/%2F/x/..//nova.example",
    "/sign-in?next=/a",
    "/enroll",
  ]) {
    const path = safeNext(next);
    assert.ok(
      path.startsWith("/") && !path.startsWith("//") && !/sign-in|enroll/.test(path),
      `${next} -> ${path}`,
    );
  }
});

test("dates: short, relative, in the language", () => {
  const now = new Date(2026, 11, 21, 14, 32).getTime();
  const at = (...parts: [number, number, number, number?, number?]) =>
    new Date(...(parts as [number, number, number])).toISOString();
  assert.equal(shortDay("en", "2026-12-01", now), "1 Dec");
  assert.equal(shortDay("fr", "2026-12-01", now), "1 déc.");
  assert.equal(shortDay("en", "2025-12-01", now), "1 Dec 2025");
  assert.equal(compact("fr", at(2026, 11, 21, 9, 5), now), "09:05");
  assert.equal(compact("fr", at(2026, 10, 5, 9, 5), now), "5 nov.");
  // French puts a no-break space before the unit.
  assert.equal(ago("fr", at(2026, 11, 21, 14, 30), now).replace(/\s/g, " "), "il y a 2 min");
  assert.equal(ago("fr", at(2026, 11, 20, 1), now), "hier");
  assert.equal(ago("en", at(2026, 11, 1), now), "1 Dec");
  assert.equal(duration("en", 90_000), "1 min");
  assert.equal(duration("fr", 38 * 60_000).replace(/\s/g, " "), "38 min");
});

test("accents: the account keeps the preset's name, the page its colour", () => {
  assert.equal(accentColor("violet"), "#8E7CFF");
  assert.equal(accentColor("#123456"), "#123456");
  assert.equal(accentName("#8e7cff"), "violet");
  assert.equal(accentName("#ABCDEF"), "#abcdef");
});

test("passkey data: base64url both ways", () => {
  const bytes = Uint8Array.from([251, 255, 0, 62, 63]);
  assert.equal(toBase64url(bytes.buffer), "-_8APj8");
  assert.deepEqual(fromBase64url("-_8APj8"), bytes);
});

test("browsers are named from their User-Agent", () => {
  assert.deepEqual(
    readAgent(
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0 Safari/537.36 Edg/143.0",
    ),
    { browser: "Edge", system: "Linux" },
  );
  assert.deepEqual(
    readAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1"),
    { browser: "Safari", system: "iPhone" },
  );
  assert.deepEqual(readAgent("curl/8"), { browser: null, system: null });
});
