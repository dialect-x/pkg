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
      header=sqlite.h
      binding=(--integer s64=sqlite3_int64 --out sqlite3_status64=1,2
        dx:sqlite/database@0.1.0 sql
        version=sqlite3_libversion version-number=sqlite3_libversion_number
        source-id=sqlite3_sourceid threadsafe=sqlite3_threadsafe error-string=sqlite3_errstr
        memory-used=sqlite3_memory_used memory-highwater=sqlite3_memory_highwater status64=sqlite3_status64)
      flags+=(-DHOST_SQLITE)
      links+=(-lsqlite3)
      ;;
    mmap)
      package=$root/incubator/io/mapped-file
      header=mapping.h
      binding=(dx:mmap/mapping@0.1.0 mm)
      flags+=(-DHOST_MMAP)
      ;;
    *) usage ;;
  esac
  if [[ -e $work/$header ]]; then usage; fi
  wasm-tools component wit "$package/wit" --json |
    dx run "$runtime/main.dx" "${binding[@]}" > "$work/$header"
  sources+=("$package/native/provider.c")
done

stage=$(mktemp -d "$(dirname -- "$output")/.native-host.XXXXXXXX")
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
  -isystem "$sdk/include" -I"$work" -I"$runtime/native" \
  "${sources[@]}" "${links[@]}" -o "$stage/host"
mv -f -- "$stage/host" "$output"
