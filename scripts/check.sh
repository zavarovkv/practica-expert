#!/usr/bin/env bash
# Run the same checks locally and on the build runner without cloud credentials.
set -euo pipefail
cd "$(dirname "$0")/.."
PYTHONPATH=scripts python3 -B -m unittest discover -s tests
hugo --minify --panicOnWarning --cleanDestinationDir
python3 -B scripts/publish_site.py public
test -z "$(git ls-files '*.otf')"

python3 -m http.server 1313 --directory public --bind 127.0.0.1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
curl -fsS --retry 5 --retry-connrefused --max-time 10 http://127.0.0.1:1313/ -o /dev/null
kill -0 "$server"
node tests/site.cjs
