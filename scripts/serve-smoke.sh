#!/bin/sh
# Starts the dev server as `npm run serve` does, fetches the pages and files a visit needs, stops it.
# Prints one line; exit status non-zero if the server dies or any request fails.
cd "$(dirname "$0")/.." || exit 1
port=8391
log=$(mktemp)
TIDES_SOURCE=fixtures npx @11ty/eleventy --serve --port=$port --output="$(mktemp -d)" > "$log" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null; wait $pid 2>/dev/null; rm -f "$log"' EXIT
for _ in $(seq 1 40); do
  curl -s -o /dev/null "http://localhost:$port/" && break
  kill -0 $pid 2>/dev/null || break
  sleep 0.5
done
bad=""
for path in / /about/ /assets/js/app.js /assets/css/tokens.css /data/tide/2026-12-31.json; do
  code=$(curl -s -o /dev/null -w "%{http_code}" "http://localhost:$port$path")
  [ "$code" = 200 ] || bad="$bad $path→$code"
done
if [ -z "$bad" ] && kill -0 $pid 2>/dev/null; then echo "serve: ok"; exit 0; fi
echo "serve: FAILED$bad"; grep -iE "error" "$log" | grep -v ExperimentalWarning | head -3
exit 1
