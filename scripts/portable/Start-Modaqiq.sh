#!/usr/bin/env sh
set -eu

APP_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
BUNDLED_NODE="$APP_DIR/runtime/bin/node"

if [ -x "$BUNDLED_NODE" ]; then
  RUNNER="$BUNDLED_NODE"
elif command -v node >/dev/null 2>&1; then
  RUNNER="$(command -v node)"
else
  echo "[ERROR] Bundled runtime/bin/node was not found and Node.js is not installed." >&2
  exit 1
fi

exec "$RUNNER" "$APP_DIR/launcher.mjs" "$@"
