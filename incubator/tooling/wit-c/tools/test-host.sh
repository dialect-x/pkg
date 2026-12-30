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
dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf size=measure < interface.json > buffer.h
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

reject_binding missing-drop 'Expected --drop RESOURCE=SYMBOL' --drop snapshot demo:buffer/buffer@1.0.0 buf
reject_binding duplicate-drop 'Duplicate C drop mapping' --drop snapshot=a --drop snapshot=b demo:buffer/buffer@1.0.0 buf
reject_binding bad-drop 'Invalid C destructor' --drop 'snapshot=release()' demo:buffer/buffer@1.0.0 buf
reject_binding foreign-drop 'Unused C drop mapping' --drop snapshot=release \
  demo:buffer/archive@1.0.0 arc demo:buffer/buffer@1.0.0=buf
reject_binding listed-drop 'Use --drop when generating a C header' --drop snapshot=release --functions demo:buffer/buffer@1.0.0
reject_binding repeated 'Duplicate WIT function' demo:buffer/buffer@1.0.0 buf size=first size=second
reject_binding mistyped 'Unknown WIT function' demo:buffer/buffer@1.0.0 buf typo=unknown
reject_binding owned 'An owned handle output requires --own' --out duplicate=0 \
  demo:buffer/buffer@1.0.0 buf copy=duplicate
reject_binding static 'Expected a scalar or tuple result' demo:buffer/buffer@1.0.0 buf '[static]snapshot.counts=totals'
dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf copy=duplicate '[constructor]snapshot=from_text' \
  < interface.json > factory.h
grep -Fq '_Generic(&from_text, buf_snapshot *(*)(const char *)' factory.h
grep -Fq '_Generic(&duplicate, buf_snapshot *(*)(const uint8_t *, size_t)' factory.h

flags=(-O2)
if [[ $# == 1 && $1 == --sanitize ]]; then
  flags=(-O1 -g -fsanitize=address,undefined -fno-omit-frame-pointer -fno-sanitize-recover=all)
elif [[ $# != 0 ]]; then
  echo 'Usage: test-host.sh [--sanitize]' >&2
  exit 2
fi
build_host() {
  "${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic "${flags[@]}" \
    -isystem "$sdk/include" -I. -I"$root/share" "$@" "$root/share/wit.c" \
    -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime
}
build_host "$root/tools/owner.c" -o owner
./owner
build_host "$root/example/provider.c" "$root/example/environment.c" "$root/share/wit-command.c" -o example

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

# Checks direct C strings and byte lists in a command with handwritten sibling callbacks.
mkdir -p strings/wit
cd strings
cp -R ../cli .
cp "$root/tools/string-call.dx.in" app.dx
cat >lib.dx <<'DX'
; Builds the string conversion checks.
(library "strings"
  (target app (component "entry.dx")
    (world "demo:strings/app@1.0.0" (depend (path "cli")))))
DX
cat >wit/app.wit <<'WIT'
package demo:strings@1.0.0;
interface path {
  type label = option<string>;
  type position = u32;
  resource token {
    constructor(id: s32);
    try-new: static func(id: s32) -> option<token>;
  }
  make: func(mode: s32) -> result<token, s32>;
  locate: func(mode: s32) -> result<tuple<string, option<token>, u32>, s32>;
  token-id: func(value: borrow<token>) -> s32;
  drops: func() -> u32;
  render: func(mode: u8) -> label;
  mirror: func(mode: u8) -> tuple<string, label>;
  releases: func() -> u32;
  name: func(value: string) -> string;
  optional-name: func(value: label) -> label;
  parts: func(value: string) -> tuple<string, label>;
  lookup: func(value: string) -> result<string, s32>;
  matches: func(data: list<u8>, offset: position, part: list<u8>) -> bool;
  pad: func(data: list<u8>, size: position, byte: u8) -> result<tuple<s32, list<u8>, u32>, s32>;
  length: func(value: string) -> u32;
  piece: func(mode: u8) -> result<string, list<u8>>;
}
world app {
  import path;
  import wasi:cli/environment@0.2.6;
  export wasi:cli/run@0.2.6;
}
WIT
dx fmt --check lib.dx app.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx build --target app -o strings.wasm
wasm-tools component wit strings.wasm --json > strings.json
dx run "$root/main.dx" --out parts=0,2 --out lookup_name=1 --success lookup_name=1 \
  --own locate=2 --out locate=1,3 --success locate=7 \
  --own make_token=1 --success make_token=7 --drop token=release_token \
  --free render=a0 --free mirror=a0 --out mirror=1 \
  --buffer 'pad=3,uint8_t *,size_t,4' --out pad=2,5 --success pad=1 \
  --bytes 'matches=const uint8_t *, int, const void *, size_t' demo:strings/path@1.0.0 path \
  '[constructor]token=create_token' '[static]token.try-new=create_token' \
  locate=locate make=make_token token-id=token_id drops=drop_count \
  render=render mirror=mirror releases=releases \
  name=out optional-name=optional_name parts=parts lookup=lookup_name matches=matches pad=pad < strings.json > path.h
build_host "$root/tools/string-call.c" "$root/share/wit-command.c" -o example
./example strings.wasm success
check_error() {
  if ./example strings.wasm "$1" 2>"$1.err"; then exit 1; else test "$?" = 1; fi
  grep -Fq "$2" "$1.err"
}
check_error missing-handle 'Missing WIT resource'
check_error invalid-sibling 'Expected a non-null C string'
check_error null-return 'Missing WIT resource'
check_error allocated-null 'Expected a non-null C string'
check_error allocated-invalid 'Expected UTF-8 from C string'
check_error nul 'Embedded NUL in C string'
check_error missing 'Expected a non-null C string'
check_error no-output 'Expected a non-null C string'
check_error malformed 'Expected UTF-8 from C string'
check_error optional-nul 'Embedded NUL in C string'
check_error optional-malformed 'Expected UTF-8 from C string'
check_error absent-output 'Expected a non-null C string'
check_error malformed-output 'Expected UTF-8 from C string'
check_error invalid-text 'Expected UTF-8 in WIT string'
check_error null-text 'Invalid WIT string'
check_error null-bytes 'Invalid WIT list'
check_error large-buffer 'WIT byte count exceeds the C output buffer limit'
check_error long-bytes 'WIT byte count exceeds INT_MAX'

# Check one incompatible declaration at a time so the compiler's diagnostic limit cannot hide a later assertion.
mkdir incompatible
reject_type() {
  local name=$1
  cat >| incompatible/path.h <<C
#undef $name
$2
#define $name mismatch
#include "../path.h"
#undef $name
C
  if "${CC:-cc}" -std=c11 -fsyntax-only -Iincompatible -I. -I"$root/share" -isystem "$sdk/include" \
    "$root/tools/string-call.c" 2>| wrong.log; then
    echo "Unexpectedly accepted an incompatible declaration for $name" >&2
    exit 1
  fi
  grep -Fq "Wrong signature for $name" wrong.log || { cat wrong.log >&2; exit 1; }
}
reject_type release_token 'int mismatch(struct path_token **);'
reject_type locate 'int mismatch(int, const char **, uint32_t *, struct path_token **);'
reject_type make_token 'int mismatch(int, struct path_token *);'
reject_type create_token 'const struct path_token *mismatch(int);'
reject_type render 'const char *mismatch(uint8_t);'
reject_type a0 'void mismatch(int *);'
reject_type out 'const char *mismatch(char *);'
reject_type optional_name 'char *mismatch(const char *);'
reject_type parts 'void mismatch(const char **, const char *, char **);'
reject_type pad 'int mismatch(const uint8_t *, size_t, int32_t *, const uint8_t *, size_t, uint32_t *, uint8_t);'
reject_type matches 'bool mismatch(const uint8_t *, int, uint32_t, void *, size_t);'
echo 'WIT C provider checks passed'
