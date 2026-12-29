#!/usr/bin/env bash
# Uses one set of boundary cases for the dX component and an optional Rust replacement.
set -euCo pipefail
unset CDPATH
if (( $# )) && [[ $# != 1 || $1 != --rust ]]; then
  echo 'Usage: bash tools/test-component.sh [--rust]' >&2
  exit 2
fi
root=$(cd -P -- "$(dirname -- "$0")/.." && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/layout.XXXXXXXX")
work=$(cd -P -- "$work" && pwd)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$root"
dx deps --wit --target provider --check-adapters wasm
dx build --target provider -o "$work/layout.wasm"
wasm-tools component wit "$work/layout.wasm" >"$work/exports"
grep -Fq 'export dx:layout/geometry@0.1.0;' "$work/exports"

check_point() {
  local result=$1 args=$2
  wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "contains($args)" "$component" |
    cmp - <(printf '%s\n' "$result")
}

check_component() {
  local component=$1
  check_point true '-3,7,9,4,-3,7'
  check_point true '-3,7,9,4,5,10'
  check_point false '-3,7,9,4,6,10'
  check_point false '-3,7,9,4,5,11'
  check_point false '0,0,0,1,0,0'
  check_point false '0,0,1,-1,0,0'
  check_point true '2147483646,-2147483648,2,1,2147483647,-2147483648'
  check_point false '-2147483648,0,2,1,2147483647,0'
}

check_component "$work/layout.wasm"
if [[ ${1-} == --rust ]]; then
  "${RUSTC:-rustc}" --edition=2024 --target wasm32-unknown-unknown --crate-type cdylib \
    -C panic=abort -O tools/geometry.rs -o "$work/core.wasm"
  wasm-tools component embed --world provider wit "$work/core.wasm" -o "$work/embedded.wasm"
  wasm-tools component new "$work/embedded.wasm" -o "$work/rust.wasm"
  wasm-tools component wit "$work/rust.wasm" | cmp - "$work/exports"
  check_component "$work/rust.wasm"
fi
