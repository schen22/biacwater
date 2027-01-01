#!/bin/sh
# Loads the built home page in headless Chrome (inside the sandbox, with a throwaway profile; never
# the owner's profile or tabs) and checks the app ran: date bar filled, hero metrics and both charts rendered,
# no "undefined"/"NaN", no uncaught error in the console. Prints one line.
# Usage: scripts/browser-check.sh <built site dir>
site=${1:?built site dir}
chrome=${CHROME_PATH:-"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"}
[ -x "$chrome" ] || { echo "browser: skipped (no Chrome)"; exit 0; }
port=8392
if curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$port/"; then echo "browser: FAILED port $port already in use"; exit 1; fi
tmp=$(mktemp -d)
python3 -I -m http.server $port --bind 127.0.0.1 --directory "$site" > /dev/null 2>&1 &
server=$!
trap 'kill $server 2>/dev/null; wait $server 2>/dev/null; rm -rf "$tmp"' EXIT
for _ in $(seq 1 20); do curl -s -o /dev/null "http://127.0.0.1:$port/" && break; sleep 0.25; done
kill -0 $server 2>/dev/null || { echo "browser: FAILED local server did not start"; exit 1; }
"$chrome" --headless=new --disable-gpu --no-first-run --no-default-browser-check \
  --user-data-dir="$tmp/profile" --enable-logging=stderr --v=0 \
  --virtual-time-budget=8000 --timeout=20000 --dump-dom "http://127.0.0.1:$port/" \
  > "$tmp/dom.html" 2> "$tmp/chrome.log"
bad=""
grep -q 'data-slot="label"[^>]*>[^<][^<]*</p>' "$tmp/dom.html" || bad="$bad date-bar-empty"
grep -q 'class="summary-time[^"]*"[^>]*>Conditions at [^<][^<]*</h2>' "$tmp/dom.html" || bad="$bad summary-time-empty"
metrics=$(grep -o 'class="hero-metric' "$tmp/dom.html" | wc -l | tr -d ' ')
[ "$metrics" -ge 6 ] || bad="$bad hero-metrics=$metrics"
grep -qE '>[^<]*(undefined|NaN)[^<]*<' "$tmp/dom.html" && bad="$bad undefined-or-NaN"
canvases=$(grep -o '<canvas' "$tmp/dom.html" | wc -l | tr -d ' ')
[ "$canvases" -ge 4 ] || bad="$bad charts=$canvases"
# Each chart's slider is lined up with its plot area (offset = the y axis width, set by the script).
aligned=$(grep -oE '<input class="cursor-range"[^>]*style="[^"]*margin-inline-start: [1-9][0-9]*px' "$tmp/dom.html" | wc -l | tr -d ' ')
[ "$aligned" -ge 4 ] || bad="$bad sliders-aligned=$aligned"
# Each chart card links its data source.
links=$(grep -o 'data-slot="name" href="https' "$tmp/dom.html" | wc -l | tr -d ' ')
[ "$links" -ge 4 ] || bad="$bad source-links=$links"
errors=$(grep -E 'CONSOLE.*(Uncaught|Error)' "$tmp/chrome.log" | head -2)
[ -z "$errors" ] || bad="$bad console-error"
if [ -z "$bad" ]; then echo "browser: ok ($metrics hero metrics, $canvases charts, $aligned sliders aligned)"; exit 0; fi
echo "browser: FAILED$bad"; [ -n "$errors" ] && echo "$errors" | cut -c1-200
exit 1
