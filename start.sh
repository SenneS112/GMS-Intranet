#!/usr/bin/env sh
# Start de website op Linux/macOS. Vereist Node.js 22.13 of nieuwer.
set -e
cd "$(dirname "$0")/web"
if ! node -e "require('node:sqlite')" >/dev/null 2>&1; then
  echo "Node.js 22.13 of nieuwer is nodig (https://nodejs.org)."; exit 1
fi
[ -d node_modules/express ] || npm install --omit=dev --no-audit --no-fund
exec node --disable-warning=ExperimentalWarning server.js
