#!/bin/bash
# Makes up rigged people and a picture of them, to pick some or to see what a change of human.py
# does. Usage: people.sh [how many] [first seed] [folder]
set -euo pipefail
tools="$(cd "$(dirname "$0")" && pwd)"
blender="${BLENDER:-/Applications/Blender.app/Contents/MacOS/Blender}"
count="${1:-12}"
first="${2:-1}"
folder="${3:-${TMPDIR:-/tmp}/people}"
folder="${folder//\/\//\/}"
mkdir -p "$folder"
run() {
  PYTHONPATH="$tools" PYTHONDONTWRITEBYTECODE=1 "$blender" --background --factory-startup \
    --python-use-system-env --python-exit-code 1 "$@" > "$folder/blender.log" 2>&1 \
    || { tail -20 "$folder/blender.log" >&2; exit 1; }
}
run --python "$tools/crowd.py" -- "$folder" "$count" "$first"
# Every one with all their numbers, to copy the good ones into a cast.
grep "^PERSON" "$folder/blender.log" | cut -c8- > "$folder/people.txt" || true
files=()
for ((seed = first; seed < first + count; seed++)); do
  files+=("$folder/person_$(printf %04d "$seed").glb")
done
run --python "$tools/look.py" -- "$folder/people.png" "${files[@]}"
echo "$folder/people.png"
