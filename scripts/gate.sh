#!/bin/sh
# Full gate in ~7 lines: type check, scratch build, stray .md check, dev-server smoke, headless-Chrome page check, all tests.
# Exit status is non-zero if any part fails.
cd "$(dirname "$0")/.." || exit 1
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT

npx tsc -p . > "$out/tsc.log" 2>&1; tsc=$?
[ $tsc -eq 0 ] && echo "tsc: ok" || { echo "tsc: $(grep -c 'error TS' "$out/tsc.log") errors"; head -5 "$out/tsc.log"; }
TIDES_SOURCE=fixtures npx @11ty/eleventy --output="$out/site" --quiet > "$out/build.log" 2>&1; build=$?
tail -1 "$out/build.log"
[ $build -eq 0 ] || echo "build: FAILED"
echo "md in output: $(find "$out/site" -name '*.md' | wc -l | tr -d ' ')"

scripts/serve-smoke.sh; serve=$?
scripts/browser-check.sh "$out/site"; browser=$?

SITE_OUT="$out/site" node --test test/*.test.js $(find test/unit -name '*.test.ts' 2>/dev/null) > "$out/test.log" 2>&1
status=$?
grep -E "^ℹ (tests|pass|fail) |^✖ [a-z]" "$out/test.log" | grep -v "failing tests:" | sort -u
[ $tsc -eq 0 ] && [ $build -eq 0 ] && [ $serve -eq 0 ] && [ $browser -eq 0 ] && [ $status -eq 0 ]
