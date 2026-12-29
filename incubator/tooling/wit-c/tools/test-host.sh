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

wasm-tools component wit cli --json |
  dx run "$root/main.dx" wasi:cli/environment@0.2.6 env > environment.h
wasm-tools component wit buffer --json > interface.json
dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf < interface.json > buffer.h
if dx run "$root/main.dx" demo:buffer/buffer@2.0.0 buf < interface.json > wrong.h 2> wrong.err; then
  echo "Unexpectedly generated a different interface version" >&2
  exit 1
fi
test ! -s wrong.h
grep -Fq 'Unknown WIT package' wrong.err

flags=(-O2)
if [[ $# == 1 && $1 == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
elif [[ $# != 0 ]]; then
  echo 'Usage: test-host.sh [--sanitize]' >&2
  exit 2
fi
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
  -isystem "$sdk/include" -I. -I"$root/native" \
  "$root/example/provider.c" "$root/example/environment.c" \
  "$root/native/wit.c" "$root/native/wit-command.c" \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o example

./example --isolated test.wasm
./example test.wasm 'round trip' > success
grep -Fx 'Released 26' success
if ./example test.wasm unexpected; then exit 1; else test "$?" = 1; fi
if ./example test.wasm trap > trapped 2> diagnostic; then exit 1; else test "$?" = 1; fi
grep -Fq 'unreachable' diagnostic
grep -Fx 'Released 1' trapped
for input in surrogate 'too large'; do
  if ./example test.wasm "$input" 2> "$input.err"; then exit 1; else test "$?" = 1; fi
  grep -Fq 'Invalid WIT character' "$input.err"
done
echo 'WIT C provider checks passed'
