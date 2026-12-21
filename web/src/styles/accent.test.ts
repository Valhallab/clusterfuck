import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  AA_TEXT,
  ACCENT_PRESETS,
  accentTokens,
  accentVars,
  contrast,
  HUE_STOPS,
  hueColor,
  huePosition,
  luminance,
  mix,
  parseHex,
} from "./accent.ts";

const EXTREMES = {
  black: "#000000",
  white: "#FFFFFF",
  paleYellow: "#FFFBCC",
  nightBlue: "#0B1033",
  midGrey: "#777777",
  pureRed: "#FF0000",
  pureBlue: "#0000FF",
  // Luminance near 0.18, where black and white text are equally weak.
  crossover: "#757A2B",
};

test("parseHex accepts 3 and 6 digit colours and refuses the rest", () => {
  assert.equal(parseHex("#c6f135"), "#C6F135");
  assert.equal(parseHex("abc"), "#AABBCC");
  assert.equal(parseHex(" #FFF "), "#FFFFFF");
  for (const bad of ["", "#12", "#12345", "#gggggg", "red", "rgb(0,0,0)", "#1234567"])
    assert.equal(parseHex(bad), null, bad);
});

test("contrast follows WCAG: 21 for black on white, 1 for a colour on itself", () => {
  assert.equal(Math.round(contrast("#000000", "#FFFFFF") * 100) / 100, 21);
  assert.equal(contrast("#3F83F0", "#3F83F0"), 1);
  assert.equal(luminance("#FFFFFF"), 1);
  assert.equal(mix("#000000", "#FFFFFF", 0.5), "#808080");
});

test("presets keep the mockup text colour and the mockup gradient", () => {
  for (const p of ACCENT_PRESETS) {
    const t = accentTokens(p.color);
    assert.equal(t.accent, p.color);
    assert.equal(t.ink, p.ink, p.id);
    assert.equal(t.hi, mix(p.color, "#FFFFFF", 0.2), p.id);
  }
});

test("text on the accent reaches AA on both ends of the key, for presets and extreme colours", () => {
  const colors = [...ACCENT_PRESETS.map((p) => p.color), ...Object.values(EXTREMES)];
  for (const color of colors) {
    const t = accentTokens(color);
    assert.ok(contrast(t.ink, t.accent) >= AA_TEXT, `${color}: ink ${t.ink} on accent`);
    assert.ok(contrast(t.ink, t.hi) >= AA_TEXT, `${color}: ink ${t.ink} on ${t.hi}`);
  }
});

test("text on the accent reaches AA across the whole colour cube", () => {
  for (let r = 0; r <= 255; r += 15)
    for (let g = 0; g <= 255; g += 15)
      for (let b = 0; b <= 255; b += 15) {
        const color = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
        const t = accentTokens(color);
        const worst = Math.min(contrast(t.ink, t.accent), contrast(t.ink, t.hi));
        assert.ok(worst >= AA_TEXT, `${color}: ${worst.toFixed(2)} with ink ${t.ink}`);
      }
});

test("an invalid colour falls back to the default accent", () => {
  assert.equal(accentTokens("nope").accent, ACCENT_PRESETS[0].color);
});

test("the stylesheet defaults match the default preset and the display constant", () => {
  const css = readFileSync(new URL("./tokens.css", import.meta.url), "utf8");
  const lime = accentTokens(ACCENT_PRESETS[0].color);
  for (const [name, value] of Object.entries(accentVars(lime)))
    assert.match(css, new RegExp(`${name}:\\s*${value}\\b`, "i"), `${name} default`);
});

test("the hue track gives the colour under the thumb, and finds a colour back", () => {
  assert.equal(hueColor(0), HUE_STOPS[0]);
  assert.equal(hueColor(1), HUE_STOPS.at(-1));
  assert.equal(hueColor(-3), HUE_STOPS[0]);
  assert.equal(hueColor(2 / 7), HUE_STOPS[2]);
  for (const position of [0, 0.25, 0.5, 0.9, 1])
    assert.ok(Math.abs(huePosition(hueColor(position)) - position) < 0.01, String(position));
});
