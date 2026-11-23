#!/usr/bin/env bash
# Build the extension through the shared, cross-platform build entry point.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
exec python3 "$HERE/build.py" "$@"
