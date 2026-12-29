#!/usr/bin/env bash
# Runs the trusted integration checks with a temporary in-memory SQLite database.
set -euCo pipefail
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sqlite-test.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$(dirname "$0")/.."
dx build --module host-check.dx -o "$work/check.wasm"
"${CC:-cc}" -std=c11 -O2 -Wall -Wextra -Werror -isystem "$sdk/include" \
  native/dx-sqlite.c tools/check-host.c -L"$sdk/lib" \
  -Wl,-rpath,"$sdk/lib" -lwasmtime -lsqlite3 -o "$work/check-host"
"$work/check-host" "$work/check.wasm" storage slots tables failures returning large visiting stopping rebinding batches batch-errors veto
