#!/usr/bin/env bash
# Checks the same compiled client against providers of the track allocator.
set -euCo pipefail
unset CDPATH
if (( $# )) && [[ $# != 1 || $1 != --rust ]]; then
  echo 'Usage: bash tools/test-allocator.sh [--rust]' >&2
  exit 2
fi
cd -P -- "$(dirname -- "$0")/.."
base=$(mktemp -d "${TMPDIR:-/tmp}/tracks.XXXXXXXX")
base=$(cd -P -- "$base" && pwd)
trap 'rm -rf -- "$base"' EXIT
export DX_CACHE_DIR="$base/cache"
features=gc=y,function-references=y,tail-call=y

allocator() {
  dx deps --wit --target allocator "$@"
}
allocator --check-contract --adapters
allocator --export-adapters allocator/wasm | cmp - allocator/adapter.dx
allocator --type-declarations | cmp - allocator/wit-type.dx
allocator --export "$base/public" --docs
allocator --print-contract --docs | cmp - "$base/public/world-allocator.wit"
cmp wit/world-provider.wit "$base/public/world-provider.wit"
dx build --target allocator -o "$base/slots.wasm"
wasm-tools component wit "$base/slots.wasm" >"$base/exports"
grep -Fq 'export dx:layout/axis@0.1.0;' "$base/exports"
grep -Fq 'export dx:layout/model@0.1.0;' "$base/exports"
if grep -Eq 'import |/geometry@|stack|intersect' "$base/exports"; then exit 1; fi

# Keep only the model module and the interface package for the client.
mkdir -p "$base/ui" "$base/client/wit"
cp layout.dx lib.dx "$base/ui/"
cp -R wit "$base/ui/"
cp tools/axis-client.dx.in "$base/client/client.dx"
cat >"$base/client/lib.dx" <<'DX'
(library "ruler"
  (depend ui (path "../ui"))
  (target compare (component "adapter.dx")
    (world "example:ruler/compare@1.0.0" (depend ui))))
DX
cat >"$base/client/wit/lib.wit" <<'WIT'
package example:ruler@1.0.0;

world compare {
  import dx:layout/axis@0.1.0;
  export verify: func() -> bool;
  export overflow: func() -> s32;
}
WIT
(
  cd "$base/client"
  dx fmt --check lib.dx client.dx
  dx deps --workspace .. --wit --target compare --write-adapters client
  dx build --workspace .. --target compare -o ../client.wasm
  dx deps --workspace .. --wit --target compare --check-adapters client --check-component ../client.wasm
)
wasm-tools component wit "$base/client.wasm" >"$base/imports"
grep -F 'import dx:layout/axis@0.1.0;' "$base/imports"
cp "$base/client.wasm" "$base/original.wasm"

check_call() {
  local actual
  actual=$(wasmtime run -W "$features" --invoke "$2" "$1")
  if [[ $actual != "$3" ]]; then
    echo "${1##*/} returned $actual for $2, expected $3" >&2
    exit 1
  fi
}

check_trap() {
  if wasmtime run -W "$features" --invoke "$2" "$1" >|"$base/output" 2>|"$base/error"; then
    echo "${1##*/} accepted $2" >&2
    exit 1
  fi
  grep -Fq 'wasm trap: wasm `unreachable`' "$base/error" || { cat "$base/error" >&2; exit 1; }
}

check_component() {
  local component=$1 linked=$2
  allocator --check-component "$component"
  check_call "$component" 'arrange([], 0, 2147483647)' '[]'
  local share='{basis: share(1), min: 0, max: 16384}'
  check_call "$component" "arrange([$share, $share], 7, 0)" '[{at: 0, size: 3}, {at: 3, size: 4}]'
  check_call "$component" "arrange([{basis: share(1), min: 0, max: 1}, $share, $share], 7, 0)" \
    '[{at: 0, size: 1}, {at: 1, size: 2}, {at: 3, size: 4}]'
  check_call "$component" "arrange([$share, $share, $share], 5, 2147483647)" \
    '[{at: 0, size: 0}, {at: 2, size: 0}, {at: 4, size: 1}]'
  check_call "$component" 'arrange([{basis: percent(250), min: 0, max: 9}, {basis: pixels(12), min: 0, max: 9}], 20, 2)' \
    '[{at: 0, size: 4}, {at: 6, size: 9}]'
  check_trap "$component" 'arrange([], -1, 0)'
  check_trap "$component" 'arrange([], 16385, 0)'
  check_trap "$component" 'arrange([], 10, -1)'
  check_trap "$component" 'arrange([{basis: share(0), min: 0, max: 1}], 1, 0)'
  check_trap "$component" 'arrange([{basis: percent(1001), min: 0, max: 1}], 1, 0)'
  check_trap "$component" 'arrange([{basis: pixels(-1), min: 0, max: 1}], 1, 0)'
  check_trap "$component" 'arrange([{basis: pixels(1), min: 2, max: 1}], 1, 0)'
  dx compose "$base/client.wasm" --with "$component" -o "$linked"
  check_call "$linked" 'verify()' true
  check_trap "$linked" 'overflow()'
  cmp "$base/client.wasm" "$base/original.wasm"
  echo "Verified 1,027 layouts against ${component##*/} and rejected invalid requests."
}

check_component "$base/slots.wasm" "$base/linked.wasm"
if [[ ${1-} == --rust ]]; then
  mkdir -p "$base/rust/share"
  cp -R share/allocator "$base/rust/share/"
  mv "$base/public" "$base/rust/wit"
  cargo build --locked --manifest-path "$base/rust/share/allocator/Cargo.toml" --target wasm32-unknown-unknown \
    --release --target-dir "$base/target"
  wasm-tools component new "$base/target/wasm32-unknown-unknown/release/axis_provider.wasm" -o "$base/rust.wasm"
  wasm-tools component wit "$base/rust.wasm" | cmp - "$base/exports"
  check_component "$base/rust.wasm" "$base/rust-linked.wasm"
fi
