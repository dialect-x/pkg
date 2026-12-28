#!/usr/bin/env bash
# The starter's local launcher. Read both host and package versions from dx.lock.
set -euo pipefail
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"
title=Studio
if (( $# > 1 )); then echo 'Expected a single command' >&2; exit 2; fi
case ${1:-check} in
  check|setup|web|build|gtk) ;;
  *) echo 'Usage: bash app.sh [check|setup|web|build|gtk]' >&2; exit 2 ;;
esac
pin=$(python3 - <<'PY'
import json, pathlib, re
lock = json.loads(pathlib.Path("dx.lock").read_text())
gui = lock["libraries"][lock["roots"]["gui"]]
if not re.fullmatch(r"[a-f0-9]{40}(?:[a-f0-9]{24})?", gui["commit"]):
    raise SystemExit("Expected a pinned GUI package")
for value in (gui["repository"], gui["commit"], gui.get("directory", ".")):
    if not value or "\n" in value or "\r" in value:
        raise SystemExit("Expected one line per package field")
    print(value)
PY
)
{
  IFS= read -r source_repo
  IFS= read -r revision
  IFS= read -r directory
} <<< "$pin"
host=_build/gui-host/$revision
prefix=${directory%/*}/
subject=$revision:${prefix%/}
package=$revision:$directory

case ${1:-check} in
  setup)
    dx fetch --locked
    if [[ ! -d $host ]]; then
      mkdir -p _build/gui-host
      stage=$(mktemp -d _build/gui-host/.install.XXXXXX)
      trap 'rm -rf -- "$stage"' EXIT
      manifest=$(git -C "$source_repo" show "$revision:${prefix}web/host-files.txt")
      runtime=()
      tools=()
      while IFS= read -r file; do
        case $file in
          web/*|native/*) runtime+=("$file") ;;
          tools/*) tools+=("$file") ;;
          *) echo "Unexpected host file: $file" >&2; exit 1 ;;
        esac
      done <<< "$manifest"
      git -C "$source_repo" archive "$subject" -- "${runtime[@]}" | tar -xf - -C "$stage"
      git -C "$source_repo" archive "$package" -- "${tools[@]}" | tar -xf - -C "$stage"
      mv -nT -- "$stage" "$host"
    fi
    ;;
  check)
    dx check main.dx
    dx test .
    ;;
  web|build|gtk)
    if [[ ! -f $host/tools/build-gui.sh ]]; then
      echo 'Missing host files. Run bash app.sh setup first.' >&2
      exit 1
    fi
    if [[ $1 == gtk ]]; then
      bash "$host/tools/build-gui.sh" . _build/app.wasm
      exec gjs -m "$host/native/demo.js" _build/app.wasm "$title"
    fi
    bash "$host/tools/build-gui.sh" --web . build
    python3 - "$title" <<'PY'
import html, pathlib, sys
page = pathlib.Path("build/index.html")
page.write_text(page.read_text().replace("<title>dX GUI</title>", f"<title>{html.escape(sys.argv[1])} · dX GUI</title>"))
PY
    if [[ $1 == web ]]; then
      exec python3 -m http.server "${PORT:-8081}" --bind 127.0.0.1 --directory build
    fi
    ;;
esac
