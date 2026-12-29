#!/usr/bin/env bash
# Builds a WASI command host with the requested native providers.
set -euCo pipefail
unset CDPATH
flags=(-O2)
if [[ ${1:-} == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
  shift
fi
usage() {
  echo 'Usage: build-host.sh [--sanitize] -o FILE PROVIDER... (sqlite or mmap)' >&2
  exit 2
}
if [[ $# -lt 3 || $1 != -o || -z $2 ]]; then usage; fi
output=$2
shift 2

: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
tools=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$tools/.." && pwd -P)
runtime=$root/incubator/tooling/wit-c
if [[ -L $output || ( -e $output && ! -f $output ) ]]; then
  echo 'Expected a regular file as output' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/native-host.XXXXXXXX")
work=$(cd "$work" && pwd -P)
stage=
trap 'rm -rf -- "$work" ${stage:+"$stage"}' EXIT
export DX_CACHE_DIR="$work/cache"

sources=("$tools/host.c" "$runtime/native/wit.c" "$runtime/native/wit-command.c")
links=(-L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime)
for provider in "$@"; do
  case $provider in
    sqlite)
      package=$root/incubator/vendor/sqlite
      interface=dx:sqlite/database@0.1.0
      header=sqlite.h
      prefix=sql
      flags+=(-DHOST_SQLITE)
      links+=(-lsqlite3)
      ;;
    mmap)
      package=$root/incubator/io/mapped-file
      interface=dx:mmap/mapping@0.1.0
      header=mapping.h
      prefix=mm
      flags+=(-DHOST_MMAP)
      ;;
    *) usage ;;
  esac
  if [[ -e $work/$header ]]; then usage; fi
  wasm-tools component wit "$package/wit" --json |
    dx run "$runtime/main.dx" "$interface" "$prefix" > "$work/$header"
  sources+=("$package/native/provider.c")
done

stage=$(mktemp -d "$(dirname -- "$output")/.native-host.XXXXXXXX")
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
  -isystem "$sdk/include" -I"$work" -I"$runtime/native" \
  "${sources[@]}" "${links[@]}" -o "$stage/host"
mv -f -- "$stage/host" "$output"
