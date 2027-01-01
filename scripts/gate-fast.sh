#!/bin/sh
# Fast gate in ~3 lines: type check, unit tests and design checks (no build). Run by the pre-commit hook.
cd "$(dirname "$0")/.." || exit 1
log=$(mktemp); trap 'rm -f "$log"' EXIT
npx tsc -p . > "$log" 2>&1; tsc=$?
[ $tsc -eq 0 ] && echo "tsc: ok" || { echo "tsc: $(grep -c 'error TS' "$log") errors"; head -5 "$log"; }
files="$(find test/unit -name '*.test.ts' 2>/dev/null) test/tokens.test.js test/design-checks.test.js"
if [ -n "$files" ]; then
  node --test $files > "$log" 2>&1; unit=$?
  grep -E "^ℹ (tests|pass|fail) |^✖ [a-z]" "$log" | grep -v "failing tests:" | sort -u | tr '\n' ' '; echo
else unit=0; echo "unit: none yet"; fi
[ $tsc -eq 0 ] && [ $unit -eq 0 ]
