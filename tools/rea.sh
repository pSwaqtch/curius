#!/bin/sh
# Run the pinned workspace REA CLI with its supported local Node runtime.
set -eu
root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
runtime="$root/.tools/runtime/node_modules/node/bin/node"
launcher="$root/.tools/runtime/node_modules/rea-agents/scripts/rea.mjs"
if [ ! -x "$runtime" ] || [ ! -f "$launcher" ]; then
  echo 'REA is missing. Follow docs/research/rea-setup.md.' >&2
  exit 1
fi
exec "$runtime" "$launcher" "$@"
