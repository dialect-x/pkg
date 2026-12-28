#!/usr/bin/env bash
# Resolve main.dx and gui in the caller's workspace using one host entry.
set -euo pipefail
tools=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)
if [[ -f .local/env.sh ]]; then source .local/env.sh; fi
web=false
if [[ ${1:-} == --web ]]; then web=true; shift; fi
if [[ $# != 2 || ! -f $1/main.dx ]]; then
  echo 'Usage: bash tools/build-gui.sh APP_DIRECTORY OUTPUT.wasm' >&2
  echo '       bash tools/build-gui.sh --web APP_DIRECTORY SITE_DIRECTORY' >&2
  exit 2
fi
output=$2
if $web; then
  mkdir -p -- "$2"
  output="$2/app.wasm"
fi
entry=$tools/entry.dx
if [[ ! -f $entry ]]; then entry+=.in; fi
dx build --workspace . --module --stdin-file "$1/gui.dx" -o "$output" < "$entry"
if $web; then
  cp -- "$tools/standalone.html" "$2/index.html"
  while IFS= read -r asset; do
    case "$asset" in
      web/*.js|web/*.css) cp -- "$tools/../$asset" "$2/" ;;
    esac
  done < "$tools/../web/host-files.txt"
fi
