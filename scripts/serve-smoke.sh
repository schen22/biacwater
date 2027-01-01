#!/bin/sh
# Starts the dev server as `npm run serve` does, fetches the pages and files a visit needs, stops it.
# Prints one line; exit status non-zero if the server dies, the port was already taken, or any
# request fails or returns the wrong content.
cd "$(dirname "$0")/.." || exit 1
port=8391
url="http://localhost:$port"
if curl -s -o /dev/null --max-time 2 "$url/"; then echo "serve: FAILED port $port already in use"; exit 1; fi
log=$(mktemp)
site=$(mktemp -d)
TIDES_SOURCE=fixtures npx @11ty/eleventy --serve --port=$port --output="$site" > "$log" 2>&1 &
pid=$!
trap 'kill $pid 2>/dev/null; wait $pid 2>/dev/null; rm -rf "$log" "$site"' EXIT
for _ in $(seq 1 40); do
  kill -0 $pid 2>/dev/null || break
  curl -s -o /dev/null "$url/" && break
  sleep 0.5
done
bad=""
# path, then text its body must contain
check() {
  body=$(curl -s --max-time 5 -w '\n%{http_code}' "$url$1")
  code=$(printf '%s' "$body" | tail -n1)
  [ "$code" = 200 ] && printf '%s' "$body" 2>/dev/null | grep -q -- "$2" || bad="$bad $1→$code"
}
check / '<main'
check /about/ '<main'
check /assets/js/app.js ''
check /assets/css/tokens.css '--ink'
check /data/tide/2026-12-31.json '"v":1'
if [ -z "$bad" ] && kill -0 $pid 2>/dev/null; then echo "serve: ok"; exit 0; fi
echo "serve: FAILED$bad"; grep -i "error" "$log" | grep -v ExperimentalWarning | head -3
exit 1
