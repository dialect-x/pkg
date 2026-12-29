#!/usr/bin/env bash
# Builds a WASI command host with the requested native providers.
set -euCo pipefail
flags=(-O2)
if [[ ${1:-} == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
  shift
fi
if [[ $# != 3 || $1 != -o || -z $2 || $3 != sqlite ]]; then
  echo 'Usage: build-host.sh [--sanitize] -o FILE sqlite' >&2
  exit 2
fi

: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
tools=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$tools/.." && pwd -P)
runtime=$root/incubator/tooling/wit-c
sqlite=$root/incubator/vendor/sqlite
output=$2
if [[ -d $output || -L $output ]]; then
  echo 'Expected a regular file as output' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/native-host.XXXXXXXX")
work=$(cd "$work" && pwd -P)
stage=
trap 'rm -rf -- "$work" ${stage:+"$stage"}' EXIT
export DX_CACHE_DIR="$work/cache"

wasm-tools component wit "$sqlite/wit" --json |
  dx run "$runtime/main.dx" dx:sqlite/database@0.1.0 sql > "$work/sqlite.h"

stage=$(mktemp -d "$(dirname -- "$output")/.native-host.XXXXXXXX")
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
  -isystem "$sdk/include" -I"$work" -I"$runtime/native" \
  "$tools/host.c" "$runtime/native/wit.c" "$runtime/native/wit-command.c" \
  "$sqlite/native/provider.c" -lsqlite3 \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o "$stage/host"
mv -f -- "$stage/host" "$output"
