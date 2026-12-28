#!/usr/bin/env bash
# Create an independent project with the committed GUI package and hosts.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
if [[ $# -lt 1 || $# -gt 2 || -z ${1:-} ]]; then
  echo 'Usage: bash tools/new-app.sh DIRECTORY [starter|contrast|blend|palette|editor]' >&2
  exit 2
fi
example=${2-starter}
case $example in
  starter) title=Studio ;;
  contrast) title=Contrast ;;
  blend) title=Blend ;;
  palette) title=Palette ;;
  editor) title=Editor ;;
  *) echo 'Choose starter, contrast, blend, palette or editor.' >&2; exit 2 ;;
esac
parent=$(cd -- "$(dirname -- "$1")" && pwd -P)
name=$(basename -- "$1")
target=$parent/$name
if [[ -e $target || -L $target ]]; then
  echo "Destination already exists: $target" >&2
  exit 1
fi
if [[ ! $name =~ ^[a-z][a-z0-9]*(-[a-z0-9]+)*$ ]]; then
  echo 'Choose an app name like sign or my-sign using lowercase letters, digits and hyphens.' >&2
  exit 2
fi
# The examples use template suffixes to stay outside the package source inventory.
repo=$(git -C "$root" rev-parse --show-toplevel)
prefix=$(git -C "$root" rev-parse --show-prefix)
pin=$(git -C "$repo" rev-parse --verify HEAD)
package=${prefix%/}
colors=${prefix%ui/gui/}graphics/color
suffix=.in
extra=
# A sibling directory gives the manifest the same relative Git source.
stage=$(mktemp -d "$parent/.gui-app.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
# Bash 3.2 can continue after a failed subshell, so finish setup in this shell.
cd -- "$stage"
python3 - "$name" "$repo" "$pin" "$package" "$colors" "$example" "$extra" > lib.dx <<'PY'
import json
import os
from pathlib import PurePosixPath
import sys

name, repo, pin, package, colors, example, extra = sys.argv[1:]
ui = PurePosixPath(package).parent
grants = {"gui": package, "drawing": ui / "scene", "flow": ui / "runtime", "components": ui / "components"}
if example == "editor":
    grants["editing"] = ui / "editing"
if example in ("contrast", "blend", "palette"):
    grants["colors"] = colors
reserved = {"std", "frame", "layout", "editing"} | {PurePosixPath(p).name for p in grants.values()}
if name in reserved:
    raise SystemExit(f"Choose an app name different from the library {name}")
print(f'(library "{name}"')
for alias, path in grants.items():
    args = [os.path.relpath(repo), pin, str(path)]
    source = " ".join(json.dumps(value, ensure_ascii=False) for value in args)
    print(f'  (depend {alias} (git {source}))')
if extra:
    print("  " + extra)
print(")")
PY
for file in main.dx main.test.dx; do
  git -C "$repo" show "$pin:${prefix}examples/$example/$file$suffix" > "$file"
done
git -C "$repo" show "$pin:${prefix}tools/app.sh" | sed "s/^title=Studio$/title=$title/" > app.sh
printf '/_build/\n/build/\n' > .gitignore
dx fetch
bash app.sh setup
bash app.sh check
cd -- "$parent"
mv -nT -- "$stage" "$target"
[[ ! -e $stage ]] || { echo "Destination already exists: $target" >&2; exit 1; }
trap - EXIT
printf 'Created %s at GUI %s\n' "$name" "$pin"
printf 'cd %q\nbash app.sh web\n' "$target"
