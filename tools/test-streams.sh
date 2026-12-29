#!/usr/bin/env bash
# Implements the WASI imports retained by a compiled command with generated C providers.
set -euCo pipefail
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
tools=$(cd "$(dirname "$0")" && pwd -P)
root=$(cd "$tools/../incubator" && pwd -P)
runtime=$root/tooling/wit-c
flags=(-O2)
if [[ $# == 1 && $1 == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
elif [[ $# != 0 ]]; then
  echo 'Usage: test-streams.sh [--sanitize]' >&2
  exit 2
fi
work=$(mktemp -d "${TMPDIR:-/tmp}/wit-streams.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"

bash "$tools/build-example.sh" mmap guest
wasm-tools component wit guest/app.wasm --json > retained.json
generate() {
  dx run "$runtime/main.dx" "$@" < retained.json > "$2.h"
}
generate wasi:cli/environment@0.2.6 env
generate wasi:io/error@0.2.6 err
generate wasi:io/streams@0.2.6 stream wasi:io/error@0.2.6=err
generate wasi:cli/stdout@0.2.6 out wasi:io/streams@0.2.6=stream
generate wasi:cli/stderr@0.2.6 diag wasi:io/streams@0.2.6=stream
wasm-tools component wit guest/mapped-file/wit --json |
  dx run "$runtime/main.dx" dx:mmap/mapping@0.1.0 mm > mapping.h

"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
  -isystem "$sdk/include" -I. -I"$runtime/native" \
  "$tools/example/capture.c" "$root/io/mapped-file/native/provider.c" \
  "$runtime/native/wit.c" "$runtime/native/wit-command.c" \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o capture
printf '🍋Hello\nsecond' > 'two lines'
# A trap also returns status one but writes a diagnostic to the real stderr.
if ! ./capture guest/app.wasm 'two lines' > log 2>&1 || [[ -s log ]]; then
  cat log >&2
  exit 1
fi
echo 'WASI stream checks passed'
