#!/bin/bash
# Rebuilds everything in apps/client/public/media. Needs Blender 4.2 or newer; set BLENDER if it
# is not in the usual place. `build.sh characters` rebuilds only that part.
set -euo pipefail
cd "$(dirname "$0")"
blender="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
out="$(cd .. && pwd)/apps/client/public/media"
mkdir -p "$out"
pids=()
for part in "${@:-characters props media}"; do
  for script in $part; do
    "$blender" --background --factory-startup --python-exit-code 1 --python "$script.py" -- "$out" \
      > "${TMPDIR:-/tmp}/peer-assets-$script.log" 2>&1 &
    pids+=("$!:$script")
  done
done
failed=0
for entry in "${pids[@]}"; do
  script="${entry#*:}"
  if ! wait "${entry%%:*}"; then
    failed=1
    echo "$script.py failed:" >&2
    tail -20 "${TMPDIR:-/tmp}/peer-assets-$script.log" >&2
  fi
done
ls -lh "$out" | awk 'NR > 1 { print $5, $9 }'
exit "$failed"
