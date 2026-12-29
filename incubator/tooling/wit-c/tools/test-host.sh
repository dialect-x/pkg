#!/usr/bin/env bash
# Builds a native provider and a WASI guest from the same WIT definition.
set -euCo pipefail
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/wit-c.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"

cd "$work"
mkdir buffer cli wit
cp "$root/example/buffer.wit" buffer/
cp "$root/example/cli.wit" cli/
cp "$root/example/app.wit" wit/
cp "$root/example/lib.dx.in" lib.dx
cp "$root/example/app.dx.in" app.dx
dx fmt --check lib.dx app.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o test.wasm
bash "$root/../../../tools/check-interface.sh" test.wasm buffer demo:buffer/buffer@1.0.0
bash "$root/../../../tools/check-interface.sh" test.wasm buffer demo:buffer/archive@1.0.0

wasm-tools component wit cli --json |
  dx run "$root/main.dx" wasi:cli/environment@0.2.6 env > environment.h
wasm-tools component wit buffer --json > interface.json
dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf < interface.json > buffer.h
dx run "$root/main.dx" demo:buffer/archive@1.0.0 arc demo:buffer/buffer@1.0.0=buf < interface.json > archive.h
reject_binding() {
  local name=$1 message=$2
  shift 2
  if dx run "$root/main.dx" "$@" < interface.json > "$name.h" 2> "$name.err"; then
    echo "Unexpectedly generated $name.h" >&2
    exit 1
  fi
  test ! -s "$name.h"
  grep -Fq "$message" "$name.err"
}
reject_binding wrong 'Unknown WIT package' demo:buffer/buffer@2.0.0 buf
reject_binding missing 'Missing C prefix' demo:buffer/archive@1.0.0 arc
reject_binding invalid 'Expected OWNER=PREFIX' demo:buffer/archive@1.0.0 arc buf
reject_binding duplicate 'Duplicate WIT resource owner' demo:buffer/archive@1.0.0 arc \
  demo:buffer/buffer@1.0.0=buf demo:buffer/buffer@1.0.0=other

flags=(-O2)
if [[ $# == 1 && $1 == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
elif [[ $# != 0 ]]; then
  echo 'Usage: test-host.sh [--sanitize]' >&2
  exit 2
fi
build_host() {
  "${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
    -isystem "$sdk/include" -I. -I"$root/native" "$@" "$root/native/wit.c" \
    -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime
}
build_host "$root/tools/owner.c" -o owner
./owner
build_host "$root/example/provider.c" "$root/example/environment.c" "$root/native/wit-command.c" -o example

./example --isolated test.wasm
./example test.wasm copies > batch
grep -Fx 'Released 5 buffer and 0 archive snapshots' batch
if ./example --fail-batch test.wasm copies > failed 2> failed.err; then exit 1; else test "$?" = 1; fi
grep -Fq 'Failed batch' failed.err
cmp batch failed
./example test.wasm 'round trip' > success
grep -Fx 'Released 26 buffer and 1 archive snapshots' success
if ./example test.wasm unexpected; then exit 1; else test "$?" = 1; fi
if ./example test.wasm trap > trapped 2> diagnostic; then exit 1; else test "$?" = 1; fi
grep -Fq 'unreachable' diagnostic
grep -Fx 'Released 1 buffer and 1 archive snapshots' trapped
for input in surrogate 'too large'; do
  if ./example test.wasm "$input" 2> "$input.err"; then exit 1; else test "$?" = 1; fi
  grep -Fq 'Invalid WIT character' "$input.err"
done
echo 'WIT C provider checks passed'
