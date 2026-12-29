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

mkdir cli io wit sqlite stream
cp "$tools/../stable/io/stream/"{lib,chunk}.dx stream/
cp "$tools/wasi/cli.wit" cli/
cp "$tools/wasi/io.wit" io/
cp -R "$package/wit" "$package/lib.dx" "$package/database.dx" "$package/host.dx" sqlite/
cp "$package/example/app.wit" wit/
cp "$package/example/lib.dx.in" lib.dx
cp "$package/example/app.dx.in" app.dx
dx fmt --check app.dx lib.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o kv.wasm
wasm-tools validate kv.wasm

key="O'Brien 🍋"
test "$(./host kv.wasm 'sample db' "$key" first)" = first
test "$(./host kv.wasm 'sample db' "$key" second)" = second
test "$(./host kv.wasm 'sample db' "$key")" = second
test "$(./host kv.wasm 'sample db' missing)" = 'Key not found'
# Split the UTF-8 bytes of a single character across two WASI writes.
large=$(printf '%04095d🍋%04096d' 0 0)
printf '%s\n' "$large" > expected-value
./host kv.wasm 'sample db' large "$large" > written-value
./host kv.wasm 'sample db' large > stored-value
cmp expected-value written-value
cmp expected-value stored-value
if ./host kv.wasm absent key > output 2> diagnostic; then exit 1; else test "$?" = 1; fi
test ! -e absent
test ! -s output
grep -Fq 'SQLite 14 ' diagnostic

mv app.dx kv.dx
cp "$package/tools/check.dx.in" app.dx
dx fmt --check app.dx
dx build --target app -o check.wasm
wasm-tools validate check.wasm
wasm-tools component wit check.wasm > retained.wit
grep -Fq 'import dx:sqlite/database@0.1.0;' retained.wit
grep -Fq 'export wasi:cli/run@0.2.6;' retained.wit
# The compiler discards unused methods, so compare the retained calls with the complete interface.
operations() {
  sed -n 's/^[[:space:]]*\([-a-z0-9]*\): func(.*/\1/p' | LC_ALL=C sort
}
operations < sqlite/wit/sqlite.wit > expected
sed -n '/^package dx:sqlite@0\.1\.0 {$/,/^}/p' retained.wit | operations > actual
test -s expected
diff -u expected actual

./host check.wasm verify 'check 🍋.db'
if ./host check.wasm trap 'check 🍋.db' > ignored 2> trapped; then exit 1; else test "$?" = 1; fi
grep -Fxq 'Open transaction' trapped
grep -Fq 'unreachable' trapped
./host check.wasm recover 'check 🍋.db'
echo 'SQLite WIT checks passed'
