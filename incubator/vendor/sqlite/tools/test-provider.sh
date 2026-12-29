#!/usr/bin/env bash
# Exercises every SQLite binding in a real WASI component and verifies persisted results.
set -euCo pipefail
package=$(cd "$(dirname "$0")/.." && pwd -P)
tools=$(cd "$package/../../../tools" && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/sqlite-wit.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
bash "$tools/build-host.sh" "$@" -o host sqlite
bash "$tools/build-example.sh" sqlite guest
cd guest

key="O'Brien 🍋"
test "$(../host app.wasm 'sample db' "$key" first)" = first
test "$(../host app.wasm 'sample db' "$key" second)" = second
test "$(../host app.wasm 'sample db' "$key")" = second
test "$(../host app.wasm 'sample db' missing)" = 'Key not found'
# Split the UTF-8 bytes of a single character across two WASI writes.
large=$(printf '%04095d🍋%04096d' 0 0)
printf '%s\n' "$large" > expected-value
../host app.wasm 'sample db' large "$large" > written-value
../host app.wasm 'sample db' large > stored-value
cmp expected-value written-value
cmp expected-value stored-value
if ../host app.wasm absent key > output 2> diagnostic; then exit 1; else test "$?" = 1; fi
test ! -e absent
test ! -s output
grep -Fq 'SQLite 14 ' diagnostic

mv app.dx kv.dx
cp "$package/tools/check.dx.in" app.dx
dx fmt --check app.dx
dx build --target app -o check.wasm
bash "$tools/check-interface.sh" check.wasm sqlite/wit/sqlite.wit dx:sqlite/database@0.1.0
../host check.wasm verify 'check 🍋.db'
check_trap() {
  if ../host check.wasm "$1" 'check 🍋.db' >| ignored 2>| trapped; then exit 1; else test "$?" = 1; fi
  grep -Fxq "$2" trapped
  grep -Fq 'unreachable' trapped
  ../host check.wasm recover 'check 🍋.db'
}
check_trap trap 'Open transaction'
check_trap trap-backup 'Open backup'
echo 'SQLite WIT checks passed'
