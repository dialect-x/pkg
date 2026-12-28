#!/usr/bin/env bash
# Checks a mapped file after closing its descriptor and dropping the linker.
set -euCo pipefail
if (( $# > 1 )) || [[ $# == 1 && $1 != --sparse ]]; then
  echo 'Usage: bash tools/test-host.sh [--sparse]' >&2
  exit 2
fi
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/mapped-file.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$(dirname "$0")/.."
# Byte-array users can instantiate the view module without a custom host.
dx build --module view.dx -o "$work/view.wasm"
wasmtime run -W gc=y,tail-call=y,function-references=y "$work/view.wasm"
dx build --module host-check.dx -o "$work/check.wasm"
"${CC:-cc}" -std=c11 -O2 -Wall -Wextra -Werror -isystem "$sdk/include" \
  native/dx-mapped-file.c tools/check-host.c -L"$sdk/lib" \
  -Wl,-rpath,"$sdk/lib" -lwasmtime -o "$work/check-host"

: > "$work/empty"
"$work/check-host" "$work/check.wasm" "$work/empty" empty
printf '\000\001' > "$work/input"
printf '\052\053' | dd of="$work/input" bs=65536 seek=1 conv=notrunc 2>"$work/middle"
printf '\000\377' | dd of="$work/input" bs=65536 seek=2 conv=notrunc 2>"$work/end"
"$work/check-host" "$work/check.wasm" "$work/input" search pages unaligned bounds
if "$work/check-host" "$work/check.wasm" "$work" empty 2>"$work/error"; then exit 1; fi
grep -Fq 'Expected a regular file' "$work/error"

# Only request a 4 GiB hole on a filesystem that supports sparse files.
if [[ ${1-} == --sparse ]]; then
  : > "$work/large"
  printf '\201\000\377\100' | dd of="$work/large" bs=65536 seek=65536 conv=notrunc 2>"$work/high"
  "$work/check-host" "$work/check.wasm" "$work/large" large
fi
