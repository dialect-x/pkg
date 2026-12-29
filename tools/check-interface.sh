#!/usr/bin/env bash
# Checks the imported methods after tree shaking a WASI command.
set -euCo pipefail
if [[ $# != 3 ]]; then
  echo 'Usage: check-interface.sh COMPONENT WIT-FILE INTERFACE' >&2
  exit 2
fi

work=$(mktemp -d "${TMPDIR:-/tmp}/wit-interface.XXXXXXXX")
trap 'rm -rf -- "$work"' EXIT
wasm-tools validate "$1"
wasm-tools component wit "$1" > "$work/retained"
grep -Fq "import $3;" "$work/retained"
grep -Fq 'export wasi:cli/run@0.2.6;' "$work/retained"

generator=$(cd "$(dirname "$0")/../incubator/tooling/wit-c" && pwd -P)
# Compare canonical names so the same method on two resources stays distinct.
operations() {
  wasm-tools component wit "$1" --json |
    dx run "$generator/main.dx" --functions "$2" | LC_ALL=C sort
}
operations "$2" "$3" > "$work/expected"
operations "$1" "$3" > "$work/actual"
test -s "$work/expected"
diff -u "$work/expected" "$work/actual"
