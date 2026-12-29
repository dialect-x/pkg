#!/usr/bin/env bash
# Checks a C header against both sides of its generated WIT interface.
set -euCo pipefail
: "${WASMTIME_C_API:?Set WASMTIME_C_API to the Wasmtime C API directory}"
if [[ $# != 1 || ${1##*/} != sqlite3.h || ! -f $1 ]]; then
  echo 'Usage: test-clang.sh PATH/TO/sqlite3.h' >&2
  exit 2
fi
include=$(cd "$(dirname "$1")" && pwd -P)
sdk=$(cd "$WASMTIME_C_API" && pwd -P)
root=$(cd "$(dirname "$0")/.." && pwd -P)
work=$(mktemp -d "${TMPDIR:-/tmp}/wit-clang.XXXXXXXX")
work=$(cd "$work" && pwd -P)
trap 'rm -rf -- "$work"' EXIT
export DX_CACHE_DIR="$work/cache"
cd "$work"
mkdir build cli wit
cp "$root/example/cli.wit" cli/
cp "$root/tools/clang-call.dx.in" app.dx

extract() {
  "${CLANG:-clang}" -std=c11 -Werror=strict-prototypes -extract-api -x c-header "$1" -o -
}
id=demo:sqlite/build@1.0.0
extract "$include/sqlite3.h" > sqlite.json
dx run "$root/main.dx" --from-clang "$id" sqlite3 libversion=string libversion-number threadsafe \
  'compileoption-get=option<string>' compileoption-used=string strlike=string,string < sqlite.json > build/build.wit
wasm-tools component wit build --json | dx run "$root/main.dx" --direct "$id" sqlite3 > build.h
cat > lib.dx <<'DX'
; Builds the generated SQLite client.
(library "client"
  (target app (component "entry.dx")
    (world "demo:client/app@1.0.0" (depend (path "build")) (depend (path "cli")))))
DX
cat > wit/app.wit <<'WIT'
package demo:client@1.0.0;
world app {
  import demo:sqlite/build@1.0.0;
  export wasi:cli/run@0.2.6;
}
WIT
dx fmt --check lib.dx app.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o client.wasm
bash "$root/../../../tools/check-interface.sh" client.wasm build "$id"

cat > host.c <<'C'
#include <sqlite3.h>
#include "build.h"
#include "wit-command.h"

int main(int argc, char **argv) {
  const wit_provider provider = {&sqlite3_interface, NULL};
  return wit_command(argc, argv, &provider, 1);
}
C
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic -O2 -I. -I"$root/native" -isystem "$include" \
  -isystem "$sdk/include" host.c "$root/native/wit-command.c" "$root/native/wit.c" \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -lsqlite3 -o host
./host client.wasm

cat > limits.h <<'C'
int sample_add(int a, int b);
int sample_inspect(const char value[static 16]);
int sample_print(const char *format, ...);
C
extract "$work/limits.h" > limits.json
reject() {
  local stem=$1 reason=$2
  shift 2
  if dx run "$root/main.dx" --from-clang "$@" > "$stem.wit" 2> "$stem.err"; then
    echo "Unexpectedly accepted $stem" >&2
    exit 1
  fi
  test ! -s "$stem.wit"
  grep -Eq "$reason" "$stem.err"
}
reject inspect 'Array parameters' demo:sample/api@1.0.0 sample add inspect=string < limits.json
reject print 'Variadic functions' demo:sample/api@1.0.0 sample add print=string < limits.json
reject open 'sqlite3_open: Unsupported C type sqlite3 \* *\*$' "$id" sqlite3 threadsafe open=string < sqlite.json
echo 'Clang to WIT and native SQLite checks passed'
