// Design-system check 4 (docs/design-system.md § Checks): formatting lives in two files only, so
// every number and time on screen is formatted one way. Source scan; runs in the pre-commit hook.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const appDir = new URL("../src/app/", import.meta.url).pathname;
const allowed = new Set(["viewmodel/format.ts", "model/time.ts"]);
const banned = /\.(?:toFixed|toPrecision|toDateString|toTimeString|toUTCString|toISOString)\(|\bIntl\.|\.toLocale\w*\(|\.get(?:UTC)?(?:FullYear|Month|Date|Day|Hours|Minutes|Seconds)\(/;

test("design: toFixed, Intl, toLocale* and Date getters only in format.ts and time.ts", () => {
  const bad = [];
  let scanned = 0;
  for (const f of readdirSync(appDir, { recursive: true })) {
    if (!f.endsWith(".ts") || allowed.has(f)) continue;
    scanned++;
    readFileSync(join(appDir, f), "utf8").split("\n").forEach((line, i) => {
      if (banned.test(line)) bad.push(`src/app/${f}:${i + 1}`);
    });
  }
  assert.ok(scanned > 10, `only ${scanned} files scanned`);
  assert.deepEqual(bad, []);
});
