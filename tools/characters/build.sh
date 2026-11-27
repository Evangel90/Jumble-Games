#!/usr/bin/env bash
# Rebuild the contestant GLBs. Usage: tools/characters/build.sh [id ...]
# Needs Blender 5.x with the MPFB extension and the MakeHuman CC0 system assets
# (see docs/CASTING.md for setup).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BLENDER="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
"$BLENDER" -b --python "$ROOT/tools/characters/build.py" -- \
  "$ROOT/assets-src/characters/cast.json" "$ROOT/app/public/characters" "$@"

# Compress (meshopt + quantization): ~4 MB → ~1.3 MB per contestant. three's GLTFLoader decodes it
# (drei's useGLTF wires the meshopt decoder by default).
for f in "$ROOT"/app/public/characters/*.glb; do
  id="$(basename "$f" .glb)"
  [ "$id" = "mixamo_ch06" ] && continue
  if [ $# -gt 0 ] && [[ ! " $* " =~ " $id " ]]; then continue; fi
  npx -y @gltf-transform/cli@4.5.1 meshopt "$f" "$f" >/dev/null
done
