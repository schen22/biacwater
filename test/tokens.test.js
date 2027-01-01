// Design-system checks 3 and 5 (docs/design-system.md § Checks): contrast pairs in both themes,
// both dark blocks identical, and no colour values or font sizes outside tokens.css.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const cssDir = new URL("../src/assets/css/", import.meta.url).pathname;
const tokens = readFileSync(join(cssDir, "tokens.css"), "utf8");

const block = (re) => Object.fromEntries([...(tokens.match(re)?.[1] ?? "").matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const light = block(/^:root \{([\s\S]*?)\n\}/m);
const darkMedia = block(/:root:not\(\[data-theme="light"\]\) \{([\s\S]*?)\n  \}/);
const darkAttr = block(/:root\[data-theme="dark"\] \{([\s\S]*?)\n\}/);
const dark = { ...light, ...darkMedia };

function lum(hex) {
  const h = hex.replace("#", "").slice(0, 6);
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

// [foreground, background, minimum] — §9: text 4.5, graphics and focus 3.0.
const pairs = [
  ...["--ink", "--muted", "--accent", "--stale", "--error"].flatMap((fg) => [[fg, "--bg", 4.5], [fg, "--surface", 4.5]]),
  ...["--line", "--c-tide", "--c-wind", "--c-gust", "--c-temp", "--c-precip", "--c-humidity"].flatMap((fg) => [[fg, "--bg", 3], [fg, "--surface", 3]]),
];

for (const [name, theme] of [["light", light], ["dark", dark]]) {
  test(`tokens: contrast pairs pass in ${name}`, () => {
    const failing = pairs.filter(([fg, bg, min]) => ratio(theme[fg], theme[bg]) < min)
      .map(([fg, bg, min]) => `${fg} on ${bg}: ${ratio(theme[fg], theme[bg]).toFixed(2)} < ${min}`);
    assert.deepEqual(failing, []);
  });
}

test("tokens: both dark-theme blocks match", () => {
  assert.ok(Object.keys(light).length > 10 && Object.keys(darkMedia).length > 10, "token blocks not found");
  assert.deepEqual(darkAttr, darkMedia);
});

// Named colours (red, white…): in every declaration of a colour property or custom property, each
// word left after removing var(…) must be a non-colour keyword. Exported-style self-test below.
const colourProp = /(?:^|[\s{;])(--[\w-]+|color|background(?:-color|-image)?|fill|stroke|border(?:-(?:top|right|bottom|left|block|inline|start|end))*(?:-color)?|outline(?:-color)?|box-shadow|text-decoration(?:-color)?|caret-color|accent-color)\s*:\s*([^;}]+)/g;
const okWords = new Set(["transparent", "currentcolor", "inherit", "initial", "unset", "revert", "none", "solid", "dashed", "dotted", "double", "auto", "thin", "medium", "thick", "inset", "important", "underline", "overline", "line-through", "wavy", "var"]);
function namedColour(line) {
  for (const m of line.matchAll(colourProp)) {
    const value = m[2].replace(/var\([^)]*\)/g, "");
    const words = value.match(/[a-z][a-z-]*/gi) ?? [];
    if (words.some((w) => !okWords.has(w.toLowerCase()) && !/^(px|rem|em|%|ch|vh|vw|s|ms|deg)$/.test(w))) return true;
  }
  return false;
}

test("tokens: the named-colour scan catches every declaration and spares keywords", () => {
  for (const bad of ["a { color: red; }", "a { border: 1px solid var(--line); color: red; }", "a { margin: 0; background: var(--bg); color: white; }", "a { --x: white; }", "a { background-image: linear-gradient(red, blue); }"]) {
    assert.ok(namedColour(bad), bad);
  }
  for (const ok of ["a { color: var(--ink); }", "a { color: currentColor; border-radius: 4px; }", "a { text-decoration: underline; border-top: 1px solid var(--line); }", "a { --wk-gap: var(--space-m); }"]) {
    assert.ok(!namedColour(ok), ok);
  }
});

test("tokens: no colour values or font sizes outside tokens.css", () => {
  const files = readdirSync(cssDir, { recursive: true }).filter((f) => f.endsWith(".css") && f !== "tokens.css");
  const bad = [];
  for (const f of files) {
    readFileSync(join(cssDir, f), "utf8").split("\n").forEach((line, i) => {
      if (/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(line) || namedColour(line)) bad.push(`${f}:${i + 1} colour`);
      if (/font-size:\s*(?![\s]|var\()/.test(line)) bad.push(`${f}:${i + 1} font-size`);
    });
  }
  assert.deepEqual(bad, []);
});
