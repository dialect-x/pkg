#!/usr/bin/env bash
# Runs one dX command with the Layout component and the same C function on the host or in Wasm.
set -euCo pipefail
unset CDPATH
if (( $# )) && [[ $# != 1 || $1 != --component ]]; then
  echo 'Usage: bash tools/test-direct.sh [--component]' >&2
  exit 2
fi
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
tools=$(cd "$(dirname "$0")" && pwd -P)
layout=$tools/../stable/graphics/layout
generator=$tools/../incubator/tooling/wit-c
work=$(mktemp -d "${TMPDIR:-/tmp}/direct.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"

mkdir geometry cli wit
cp "$layout/wit/world-provider.wit" geometry/
cp "$generator/example/cli.wit" cli/
cp "$tools/example/point.dx.in" app.dx
cat >lib.dx <<'DX'
; Builds the geometry client.
(library "points"
  (target app (component "entry.dx")
    (world "example:points/app@1.0.0" (depend (path "geometry")) (depend (path "cli")))))
DX
cat >wit/app.wit <<'WIT'
package example:points@1.0.0;
world app {
  import dx:layout/geometry@0.1.0;
  export wasi:cli/run@0.2.6;
}
WIT
dx fmt --check app.dx lib.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o client.wasm
wasm-tools component wit client.wasm > retained
grep -Fq 'import dx:layout/geometry@0.1.0;' retained

# The native function must have the exact C types declared by the contract.
wasm-tools component wit geometry --json |
  dx run "$generator/main.dx" --direct dx:layout/geometry@0.1.0 exports_dx_layout_geometry > direct.h
flags=(-std=c11 -Wall -Wextra -Werror -pedantic -isystem "$sdk/include" -I. -I"$generator/share")
"${CC:-cc}" "${flags[@]}" -O2 "$tools/example/geometry.c" "$generator/share/"{wit,wit-command}.c \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -o host
./host client.wasm
cat >wrong.c <<'C'
#include <stdbool.h>
#include <stdint.h>
bool exports_dx_layout_geometry_contains(uint32_t, int32_t, int32_t, int32_t, int32_t, int32_t);
#include "direct.h"
C
if "${CC:-cc}" "${flags[@]}" -fsyntax-only wrong.c 2>wrong.log; then
  echo 'Unexpectedly accepted an unsigned coordinate' >&2
  exit 1
fi
grep -Fq 'Wrong signature for exports_dx_layout_geometry_contains' wrong.log

check_provider() {
  dx deps --wit --target provider --check-component "$work/$1.wasm" "$layout"
  dx compose client.wasm --with "$1.wasm" -o "$1-linked.wasm"
  wasmtime run -W gc=y,function-references=y,tail-call=y "$1-linked.wasm"
}
(cd "$layout" && dx build --target provider -o "$work/layout.wasm") || exit 1
check_provider layout
if [[ ${1-} == --component ]]; then
  export ZIG_GLOBAL_CACHE_DIR="$work/zig-global" ZIG_LOCAL_CACHE_DIR="$work/zig-local"
  wit-bindgen c -w provider geometry
  zig cc -target wasm32-wasi -mexec-model=reactor -Os -I. \
    provider.c "$tools/example/geometry.c" provider_component_type.o -o core.wasm
  wasm-tools component new core.wasm -o other.wasm
  wasm-tools component wit layout.wasm > exports
  wasm-tools component wit other.wasm | cmp - exports
  check_provider other
fi
echo 'Direct C binding checks passed'
