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
dx deps --wit --target provider --check-contract
dx deps --wit --target provider --check-adapters wasm
dx build --target provider -o "$work/layout.wasm"
wasm-tools component wit "$work/layout.wasm" >"$work/exports"
grep -Fq 'export dx:layout/geometry@0.1.0;' "$work/exports"

# Build one consumer of both the exposed dX module and the WIT interface.
mkdir -p "$work/ui" "$work/client/wit"
cp lib.dx layout.dx adapter.dx wasm.dx "$work/ui/"
cp -R wit allocator "$work/ui/"
cat >"$work/client/lib.dx" <<'DX'
(library "picker"
  (depend ui (path "../ui"))
  (target row (component "adapter.dx")
    (world "example:picker/row@1.0.0" (depend ui))))
DX
cat >"$work/client/wit/lib.wit" <<'WIT'
package example:picker@1.0.0;
world row {
  import dx:layout/geometry@0.1.0;
  export pick: func(x: s32, y: s32) -> s32;
}
WIT
cat >"$work/client/logic.dx" <<'DX'
(import incoming)
(import std/array)
(import std/option)
(import ui/layout :as l)

; Returns the zero-based index of the box at this point or -1 outside the boxes.
(export/fn root--pick [(x i32/T) (y i32/T)] i32/T
  (let/* [
    (bounds (new l/Box 6 4 31 3))
    (tracks (array/literal _ (l/share 1) (l/share 2) (l/share 1)))
    (boxes (l/stack bounds true tracks 1))
    (hit (array/find-index boxes (lambda [box]
      (incoming/geometry--contains (get box x) (get box y) (get box width) (get box height) x y))))]
    (option/value-or hit -1)))
DX
(
  cd "$work/client"
  dx fmt --check lib.dx logic.dx
  dx deps --workspace .. --wit --target row --write-adapters logic
  dx build --workspace .. --target row -o ../client.wasm
)
wasm-tools component wit "$work/client.wasm" | grep -F 'import dx:layout/geometry@0.1.0;'
cp "$work/client.wasm" "$work/original.wasm"

check_call() {
  local actual
  actual=$(wasmtime run -W gc=y,function-references=y,tail-call=y --invoke "$2" "$1")
  if [[ $actual != "$3" ]]; then
    echo "${component##*/} returned $actual for $2, expected $3" >&2
    exit 1
  fi
}

check_component() {
  local component=$1
  dx deps --wit --target provider --check-component "$component"
  check_call "$component" 'contains(-3,7,9,4,-3,7)' true
  check_call "$component" 'contains(-3,7,9,4,5,10)' true
  check_call "$component" 'contains(-3,7,9,4,6,10)' false
  check_call "$component" 'contains(-3,7,9,4,5,11)' false
  check_call "$component" 'contains(0,0,0,1,0,0)' false
  check_call "$component" 'contains(0,0,1,-1,0,0)' false
  check_call "$component" 'contains(2147483646,-2147483648,2,1,2147483647,-2147483648)' true
  check_call "$component" 'contains(-2147483648,0,2,1,2147483647,0)' false
  dx compose "$work/client.wasm" --with "$component" -o "$work/linked.wasm"
  check_call "$work/linked.wasm" 'pick(6,4)' 0
  check_call "$work/linked.wasm" 'pick(13,5)' -1
  check_call "$work/linked.wasm" 'pick(14,5)' 1
  check_call "$work/linked.wasm" 'pick(27,6)' 1
  check_call "$work/linked.wasm" 'pick(28,4)' -1
  check_call "$work/linked.wasm" 'pick(29,5)' 2
  check_call "$work/linked.wasm" 'pick(37,4)' -1
  check_call "$work/linked.wasm" 'pick(14,7)' -1
  cmp "$work/original.wasm" "$work/client.wasm"
}

check_component "$work/layout.wasm"
if [[ ${1-} == --rust ]]; then
  "${RUSTC:-rustc}" --edition=2024 --target wasm32-unknown-unknown --crate-type cdylib \
    -C panic=abort -O share/geometry.rs -o "$work/core.wasm"
  wasm-tools component embed --world provider wit "$work/core.wasm" -o "$work/embedded.wasm"
  wasm-tools component new "$work/embedded.wasm" -o "$work/rust.wasm"
  wasm-tools component wit "$work/rust.wasm" | cmp - "$work/exports"
  check_component "$work/rust.wasm"
fi
