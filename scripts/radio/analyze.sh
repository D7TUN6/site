#!/usr/bin/env bash
# Run the Essentia analyzer with the persistent virtualenv. The wheel needs
# libatomic/libgomp from the Nix gcc runtime, which the site unit passes in
# through RADIO_ESSENTIA_LD_LIBRARY_PATH.
set -euo pipefail
ROOT="${RADIO_ROOT:-$(cd "$(dirname "$0")/../.." && pwd)}"
PY="${RADIO_ESSENTIA_PYTHON:-$ROOT/server/generated/radio-venv/bin/python}"
if [ -n "${RADIO_ESSENTIA_LD_LIBRARY_PATH:-}" ]; then
  export LD_LIBRARY_PATH="$RADIO_ESSENTIA_LD_LIBRARY_PATH${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
fi
if [ ! -x "$PY" ]; then
  echo "radio: essentia python not found at $PY" >&2
  exit 1
fi
exec "$PY" "$ROOT/scripts/radio/analyze-radio.py" "$@"
