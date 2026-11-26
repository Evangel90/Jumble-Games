#!/usr/bin/env bash
# Rebuild the contestant GLBs. Usage: tools/characters/build.sh [id ...]
# Needs Blender 5.x with the MPFB extension and the MakeHuman CC0 system assets
# (see docs/CASTING.md for setup).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
"$BLENDER" -b --python "$ROOT/tools/characters/build.py" -- \
  "$ROOT/assets-src/characters/cast.json" "$ROOT/app/public/characters" "$@"
