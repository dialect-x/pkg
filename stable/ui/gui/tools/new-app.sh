#!/usr/bin/env bash
# Create an independent project with the committed GUI package and hosts.
set -euo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd -P)
if [[ -f $root/.local/env.sh ]]; then source "$root/.local/env.sh"; fi
source "$root/tools/layout-pin.sh"
if [[ $# -lt 1 || $# -gt 2 || -z ${1:-} ]]; then
  echo 'Usage: bash tools/new-app.sh DIRECTORY [starter|contrast|blend|palette|editor]' >&2
  exit 2
fi
example=${2-starter}
case $example in
  starter) title=Studio ;;
  contrast|blend|palette|editor) title=${example^} ;;
  *) echo 'Choose starter, contrast, blend, palette or editor.' >&2; exit 2 ;;
esac
parent=$(cd -- "$(dirname -- "$1")" && pwd -P)
name=$(basename -- "$1")
target=$parent/$name
if [[ -e $target || -L $target ]]; then
  echo "Destination already exists: $target" >&2
  exit 1
fi
if [[ ! $name =~ ^[a-z][a-z0-9]*(-[a-z0-9]+)*$ || $name == gui || $name == layout || $name == std ]]; then
  echo 'Choose an app name like sign or my-sign using lowercase letters, digits and hyphens.' >&2
  exit 2
fi
# Use the containing repository as the Git source. In the registry, template
# suffixes keep example modules out of the library's dX source inventory.
repo=$(git -C "$root" rev-parse --show-toplevel)
prefix=$(git -C "$root" rev-parse --show-prefix)
case $prefix in
  '') package=pkg/gui; suffix= ;;
  stable/ui/gui/|incubator/ui/gui/) package=${prefix%/}; suffix=.in ;;
  *) echo 'Run the generator from a GUI checkout or its package directory.' >&2; exit 1 ;;
esac
pin=$(git -C "$repo" rev-parse --verify HEAD)
# Use a sibling temporary directory. Both have the same relative Git source.
stage=$(mktemp -d "$parent/.gui-app.XXXXXX")
trap 'rm -rf -- "$stage"' EXIT
(
  cd -- "$stage"
  source_path=$(python3 - "$repo" <<'PY'
import json, os, sys
print(json.dumps(os.path.relpath(sys.argv[1]), ensure_ascii=False))
PY
)
  printf '(library "%s" (depend gui (git %s "%s" "%s")) %s)\n' \
    "$name" "$source_path" "$pin" "$package" "$(layout_dependency)" >lib.dx
  for file in main.dx main.test.dx; do
    git -C "$repo" show "$pin:${prefix}examples/$example/$file$suffix" > "$file"
  done
  git -C "$repo" show "$pin:${prefix}tools/app.sh" | sed "s/^title=Studio$/title=$title/" > app.sh
  printf '/_build/\n/build/\n' >.gitignore
  dx fetch
  verify_layout_lock dx.lock "$layout_origin"
  bash app.sh setup
  bash app.sh check
)
mv -nT -- "$stage" "$target"
[[ ! -e $stage ]] || { echo "Destination already exists: $target" >&2; exit 1; }
trap - EXIT
printf 'Created %s at GUI %s\n' "$name" "$pin"
printf 'cd %q\nbash app.sh web\n' "$target"
