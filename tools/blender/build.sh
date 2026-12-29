#!/bin/bash
# Makes the assets of a game: runs every script in its assets folder with Blender, side by side,
# which write to client/public/media. Usage: build.sh <game folder> [script ...]
# Needs Blender 4.2 or newer; set BLENDER if it is not in the usual place.
set -euo pipefail
tools="$(cd "$(dirname "$0")" && pwd)"
game="$(cd "$1" && pwd)"
shift
blender="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
out="$game/client/public/media"
mkdir -p "$out"
if [ $# -eq 0 ]; then
  for script in "$game"/assets/*.py; do set -- "$@" "$(basename "$script" .py)"; done
fi
log() { echo "${TMPDIR:-/tmp}/peer-assets-$(basename "$game")-$1.log"; }
pids=()
for script in "$@"; do
  # Lets the scripts import the helpers next to this file, and the game's own in assets/lib.
  PYTHONPATH="$tools:$game/assets/lib" PYTHONDONTWRITEBYTECODE=1 "$blender" --background --factory-startup \
    --python-use-system-env --python-exit-code 1 --python "$game/assets/$script.py" -- "$out" \
    > "$(log "$script")" 2>&1 &
  pids+=("$!:$script")
done
failed=0
for entry in "${pids[@]}"; do
  script="${entry#*:}"
  if ! wait "${entry%%:*}"; then
    failed=1
    echo "$script.py failed:" >&2
    tail -20 "$(log "$script")" >&2
  fi
done
ls -lh "$out" | awk 'NR > 1 { print $5, $9 }'
exit "$failed"
