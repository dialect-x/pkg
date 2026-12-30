#!/usr/bin/env bash
# Builds an editable example project and a WASI command in a fresh directory.
set -euCo pipefail
unset CDPATH
usage() {
  echo 'Usage: build-example.sh sqlite|mmap|both NEW-DIRECTORY' >&2
  exit 2
}
if [[ $# != 2 || -z $2 ]]; then usage; fi
tools=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$tools/../incubator" && pwd -P)
sqlite=$root/vendor/sqlite
mapped=$root/io/mapped-file
host=$root/tooling/wasi-host
case $1 in
  sqlite) example=$sqlite/example ;;
  mmap) example=$mapped/example ;;
  both) example=$tools/example ;;
  *) usage ;;
esac

mkdir -- "$2"
cd -- "$2"
export DX_CACHE_DIR="${DX_CACHE_DIR:-$(pwd -P)/_build/cache}"
mkdir cli io wit
if [[ $1 == sqlite ]]; then
  mkdir stream
  cp "$tools/../stable/io/stream/"{lib,chunk}.dx stream/
fi
cp "$host/cli/cli.wit" cli/
cp "$host/io/io.wit" io/
if [[ $1 == sqlite || $1 == both ]]; then
  mkdir sqlite
  cp -R "$sqlite/wit" "$sqlite/lib.dx" "$sqlite/database.dx" "$sqlite/host.dx" sqlite/
fi
if [[ $1 == mmap || $1 == both ]]; then
  mkdir mapped-file
  cp -R "$mapped/wit" "$mapped/lib.dx" "$mapped/file.dx" "$mapped/host.dx" "$mapped/view.dx" mapped-file/
fi
if [[ $1 == both ]]; then
  cp "$host/wit/app.wit" wit/
  cp "$host/app.dx" app.dx
else
  cp "$example/app.wit" wit/
  cp "$example/app.dx.in" app.dx
fi
cp "$example/lib.dx.in" lib.dx
dx fmt --check lib.dx app.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o app.wasm
wasm-tools validate app.wasm
