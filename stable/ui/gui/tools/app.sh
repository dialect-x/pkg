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
mapfile -t pin < <(python3 - <<'PY'
import json, pathlib, re
lock = json.loads(pathlib.Path("dx.lock").read_text())
gui = lock["libraries"][lock["roots"]["gui"]]
if gui["directory"] not in ("pkg/gui", "stable/ui/gui", "incubator/ui/gui"):
    raise SystemExit("Expected a GUI package directory")
if not re.fullmatch(r"[a-f0-9]{40}(?:[a-f0-9]{24})?", gui["commit"]):
    raise SystemExit("Expected a pinned GUI package")
print(gui["repository"])
print(gui["commit"])
print(gui["directory"])
PY
)
[[ ${#pin[@]} == 3 ]] || exit 1
source_repo=${pin[0]}
revision=${pin[1]}
prefix=
tree=$revision
if [[ ${pin[2]} != pkg/gui ]]; then
  prefix=${pin[2]}/
  tree=$revision:${pin[2]}
fi
host=_build/gui-host/$revision
if [[ -x $source_repo/.local/home/.local/bin/dx ]]; then
  export PATH="$(cd -- "$source_repo" && pwd -P)/.local/home/.local/bin:$PATH"
fi

case ${1:-check} in
  setup)
    dx fetch --locked
    if [[ ! -d $host ]]; then
      mkdir -p _build/gui-host
      stage=$(mktemp -d _build/gui-host/.install.XXXXXX)
      trap 'rm -rf -- "$stage"' EXIT
      manifest=$(git -C "$source_repo" show "$revision:${prefix}web/host-files.txt")
      mapfile -t runtime <<< "$manifest"
      git -C "$source_repo" archive "$tree" -- "${runtime[@]}" |
        tar -xf - -C "$stage"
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
