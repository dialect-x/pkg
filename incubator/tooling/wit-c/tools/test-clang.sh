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
mkdir sqlite cli wit
cp "$root/example/cli.wit" cli/
cp "$root/tools/clang-call.dx.in" app.dx

extract() {
  "${CLANG:-clang}" -std=c11 -Werror=strict-prototypes -extract-api -x c-header "$1" -o -
}
id=demo:sqlite/api@1.0.0
factory=demo:sqlite/database@1.0.0
generate_sqlite() {
  dx run "$root/main.dx" --struct sqlite3_connection=sqlite3 "$@"
}
extract "$include/sqlite3.h" > sqlite.json
native=(--integer s64=sqlite3_int64 --integer u64=sqlite3_uint64
  --own sqlite3_open=1 --success sqlite3_open=0 \
  --free sqlite3_expanded_sql=sqlite3_free \
  --own sqlite3_blob_open=6 --success sqlite3_blob_open=0 \
  --out sqlite3_status64=1,2 --out sqlite3_db_status=2,3 --out sqlite3_wal_checkpoint_v2=3,4
  --out sqlite3_table_column_metadata=4,5,6,7,8
  --success sqlite3_table_column_metadata=0 --success sqlite3_bind_int=0 --success sqlite3_db_status=0
  --buffer 'sqlite3_blob_read=1,void *,int,6' --success sqlite3_blob_read=0
  --bytes 'sqlite3_blob_write=const void *, int' --success sqlite3_blob_write=0
  --symbol version=sqlite3_libversion --symbol wal-checkpoint=sqlite3_wal_checkpoint_v2)
generate_sqlite "${native[@]}" --from-clang "$id" sqlite3 version=string libversion-number threadsafe \
  'compileoption-get=option<string>' compileoption-used=string strlike=string,string \
  'stmt-readonly=borrow<stmt>' 'column-count=borrow<stmt>' 'column-name=option<string>,borrow<stmt>' \
  'bind-parameter-name=option<string>,borrow<stmt>' 'bind-parameter-count=borrow<stmt>' \
  'bind-parameter-index=borrow<stmt>,string' 'sql=option<string>,borrow<stmt>' \
  'expanded-sql=option<string>,borrow<stmt>' \
  'str-new=own<str>,borrow<connection>' 'str-appendall=borrow<str>,string' \
  'str-length=borrow<str>' 'str-reset=borrow<str>' 'str-errcode=borrow<str>' \
  'open=string,own<connection>' 'blob-open=borrow<connection>,string,string,string,own<blob>' \
  'blob-bytes=borrow<blob>' 'blob-write=borrow<blob>,list<u8>' 'blob-read=borrow<blob>' \
  'bind-int=borrow<stmt>' 'bind-int64=borrow<stmt>' 'bind-zeroblob64=borrow<stmt>' \
  'step=borrow<stmt>' 'column-int=borrow<stmt>' 'column-int64=borrow<stmt>' \
  'last-insert-rowid=borrow<connection>' 'set-last-insert-rowid=borrow<connection>' \
  'errcode=borrow<connection>' 'errmsg=string,borrow<connection>' \
  'db-readonly=borrow<connection>,string' 'get-autocommit=borrow<connection>' \
  'table-column-metadata=borrow<connection>,option<string>,string,string,option<string>,option<string>' \
  status64 'db-status=borrow<connection>' 'wal-checkpoint=borrow<connection>,string' < sqlite.json > sqlite/api.wit
cat > sqlite/database.wit <<'WIT'
package demo:sqlite@1.0.0;
interface database {
  use api.{connection, stmt};
  prepare-first: func(db: borrow<connection>, sql: string) -> result<tuple<option<stmt>, string>, s32>;
}
WIT
wasm-tools component wit sqlite --json > api.json
generate_sqlite "${native[@]}" --direct "$id" sqlite3 < api.json > api.h
generate_sqlite --own prepare_first=2 --out prepare_first=3 --success prepare_first=0 \
  "$factory" db "$id=sqlite3" prepare-first=prepare_first < api.json > database.h
cat > lib.dx <<'DX'
; Builds the generated SQLite client.
(library "client"
  (target app (component "entry.dx")
    (world "demo:client/app@1.0.0" (depend (path "sqlite")) (depend (path "cli")))))
DX
cat > wit/app.wit <<'WIT'
package demo:client@1.0.0;
world app {
  import demo:sqlite/api@1.0.0;
  import demo:sqlite/database@1.0.0;
  export wasi:cli/run@0.2.6;
}
WIT
dx fmt --check lib.dx app.dx
dx deps --wit --target app --write-adapters app >/dev/null
dx deps --wit --target app --check-adapters app
dx build --target app -o client.wasm
bash "$root/../../../tools/check-interface.sh" client.wasm sqlite "$id"
bash "$root/../../../tools/check-interface.sh" client.wasm sqlite "$factory"

"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -pedantic -O2 -I. -I"$root/share" -isystem "$include" \
  -isystem "$sdk/include" "$root/tools/clang-call.c" "$root/share/wit-command.c" "$root/share/wit.c" \
  -L"$sdk/lib" -Wl,-rpath,"$sdk/lib" -lwasmtime -lsqlite3 -o host
./host client.wasm

cat > sample.h <<'C'
int sample_add(int a, int b);
int sample_inspect(const char value[static 16]);
int sample_print(const char *format, ...);
typedef int sample_value;
sample_value sample_echo(sample_value value);
int sample_change(sample_value *out);
void sample_split(int *left, double scale, sample_value *right);
struct Node;
typedef struct Node Handle;
int nodeSize(struct Node *node);
struct Info;
int sample_count(Handle *node, struct Info *info);
int sample_fill(void *data, int length, struct Node **node);
typedef const struct Node ReadOnly;
int sample_check(ReadOnly *node);
C
extract "$work/sample.h" > sample.json
reject() {
  local stem=$1 reason=$2
  shift 2
  if dx run "$root/main.dx" "$@" > "$stem.wit" 2> "$stem.err"; then
    echo "Unexpectedly accepted $stem" >&2
    exit 1
  fi
  test ! -s "$stem.wit"
  grep -Eq "$reason" "$stem.err"
}
reject symbol-syntax 'Expected --symbol' --symbol version --direct "$id" sqlite3 < api.json
reject duplicate-symbol 'Duplicate C symbol mapping version' --symbol version=a --symbol version=b \
  --direct "$id" sqlite3 < api.json
reject invalid-symbol 'Invalid direct C symbol bad-name' --symbol add=bad-name \
  --from-clang demo:sample/api@1.0.0 sample add < sample.json
reject missing-symbol 'Missing C function unknown' --symbol add=unknown \
  --from-clang demo:sample/api@1.0.0 sample add < sample.json
reject mixed-symbol 'Use --symbol with' --symbol version=getVersion "$id" sqlite3 < api.json
reject list-symbol 'Use --symbol with' --symbol version=getVersion --functions "$id" < api.json
reject missing-success 'Expected --success' --success sample_change --direct "$id" sqlite3 < api.json
reject duplicate-success 'Duplicate C success mapping' --success sample_change=1 --success sample_change=0 \
  --direct "$id" sqlite3 < api.json
for bad in '' -0 +1 01 x 2147483648 -2147483649; do
  reject "invalid-success-$bad" 'Invalid C success code' --success "sample_change=$bad" \
    --direct "$id" sqlite3 < api.json
done
reject missing-bytes 'Expected --bytes' --bytes sqlite3_blob_write --direct "$id" sqlite3 < api.json
reject duplicate-bytes 'Duplicate C bytes mapping' --bytes 'sqlite3_blob_write=const void *, int' \
  --bytes 'sqlite3_blob_write=const void *, size_t' --direct "$id" sqlite3 < api.json
reject wrong-length 'Unsupported C type pair const void' --bytes 'sqlite3_blob_write=const void *, size_t' \
  --from-clang "$id" sqlite3 'blob-write=borrow<blob>,list<u8>' < sqlite.json
reject writable 'Unsupported C type void' --bytes 'sqlite3_blob_read=const void *, int' \
  --from-clang "$id" sqlite3 'blob-read=borrow<blob>,list<u8>' < sqlite.json
reject duplicate-buffer 'Duplicate C buffer mapping' --buffer 'sqlite3_blob_read=1,void *,int,6' \
  --buffer 'sqlite3_blob_read=1,void *,int,9' --direct "$id" sqlite3 < api.json
reject const-output 'Unexpected C output buffer types' --buffer 'sqlite3_blob_write=1,void *,int,6' \
  --success sqlite3_blob_write=0 --from-clang "$id" sqlite3 'blob-write=borrow<blob>' < sqlite.json
reject missing-out 'Expected --out' --out sample_change --direct "$id" sqlite3 < api.json
reject duplicate-out 'Duplicate C output mapping' --out sample_change=0 --out sample_change=1 \
  --direct "$id" sqlite3 < api.json
for bad in '' ,0 0, -1 +1 01 1.0 2147483648; do
  reject "invalid-out-$bad" 'Invalid C output position' --out "sample_change=$bad" \
    --from-clang demo:sample/api@1.0.0 sample change < sample.json
done
reject extracted-drop 'Use --drop when generating a C header' --drop connection=sqlite3_close_v2 \
  --from-clang "$id" sqlite3 threadsafe < sqlite.json
reject missing-own 'Expected --own SYMBOL=POSITION' --own sqlite3_open --direct "$id" sqlite3 < api.json
reject duplicate-own 'Duplicate C own mapping' --own sqlite3_open=1 --own sqlite3_open=1 --direct "$id" sqlite3 < api.json
reject invalid-own 'Invalid C output position' --own sqlite3_open=-1 --direct "$id" sqlite3 < api.json
reject unchecked-own 'An owned C output requires a success code' --own sqlite3_open=1 \
  --from-clang "$id" sqlite3 open=string < sqlite.json
reject overlap-own 'Invalid C output positions' --out sqlite3_prepare_v2=3,4 \
  --own sqlite3_prepare_v2=3 --success sqlite3_prepare_v2=0 --struct sqlite3_connection=sqlite3 \
  --from-clang "$id" sqlite3 'prepare-v2=borrow<connection>,string,option<own<stmt>>,string' < sqlite.json
reject indirect-out 'Unsupported C output|Expected a scalar output pointer' --out sqlite3_open=1 \
  --from-clang "$id" sqlite3 threadsafe open=string < sqlite.json
reject input-out 'Expected a scalar output pointer' --out sample_add=1 \
  --from-clang demo:sample/api@1.0.0 sample add < sample.json
reject integer-syntax 'Expected --integer' --integer s32 --direct "$id" sqlite3 < api.json
reject duplicate-integer 'Duplicate C integer mapping' --integer s32=A --integer s32=B --direct "$id" sqlite3 < api.json
reject missing-integer 'Unsupported C type sample_value' --from-clang demo:sample/api@1.0.0 sample echo < sample.json
reject inspect 'Array parameters' --from-clang demo:sample/api@1.0.0 sample add inspect=string < sample.json
reject print 'Variadic functions' --from-clang demo:sample/api@1.0.0 sample add print=string < sample.json
reject numeric 'Unsupported C type' --from-clang demo:sample/api@1.0.0 sample 'change=borrow<value>' < sample.json
reject no-free 'Unsupported C type char \*' --from-clang "$id" sqlite3 \
  'expanded-sql=string,borrow<stmt>' < sqlite.json
reject borrowed-free 'A C deallocator requires a char \* return' --free sqlite3_sql=sqlite3_free \
  --from-clang "$id" sqlite3 'sql=string,borrow<stmt>' < sqlite.json
reject bad-free 'Invalid C deallocator' --free 'sqlite3_expanded_sql=free()' \
  --from-clang "$id" sqlite3 'expanded-sql=string,borrow<stmt>' < sqlite.json
reject twice-free 'Duplicate C free mapping' --free sqlite3_expanded_sql=free --free sqlite3_expanded_sql=free \
  --direct "$id" sqlite3 < api.json
reject returned-borrow 'Select own<str> or option<own<str>>' --struct sqlite3_connection=sqlite3 \
  --from-clang "$id" sqlite3 'str-new=borrow<str>,borrow<connection>' < sqlite.json
reject returned-extra 'A resource pointer return cannot be combined with output parameters' --out sqlite3_str_new=0 \
  --from-clang "$id" sqlite3 'str-new=own<str>' < sqlite.json
reject unmarked 'Select borrow<stmt>' --from-clang "$id" sqlite3 column-count < sqlite.json
reject other 'Select borrow<stmt>' --from-clang "$id" sqlite3 'column-count=borrow<blob>' < sqlite.json
reject open 'sqlite3_open: Unsupported C type sqlite3 \* *\*$' --struct sqlite3_connection=sqlite3 \
  --from-clang "$id" sqlite3 threadsafe open=string < sqlite.json
reject missing-tag 'Unsupported C type sqlite3' --from-clang "$id" sqlite3 'errcode=borrow<connection>' < sqlite.json
reject duplicate-tag 'Duplicate C struct mapping' --struct api_db=DB --struct api_db=Other --direct "$id" sqlite3 < api.json
reject repeated-tag 'Duplicate C struct tag' --symbol size=nodeSize --struct sample_node=Node --struct sample_other=Node \
  --from-clang demo:sample/api@1.0.0 sample 'size=borrow<node>' < sample.json
reject unused-tag 'Unused C struct mapping' --struct sample_missing=Node \
  --from-clang demo:sample/api@1.0.0 sample add < sample.json
reject qualified 'Unsupported C type' --struct sample_node=Node \
  --from-clang demo:sample/api@1.0.0 sample 'check=borrow<node>' < sample.json
reject numeric-tag 'Unsupported C type' --struct sample_node=sample_value \
  --from-clang demo:sample/api@1.0.0 sample 'change=borrow<node>' < sample.json
reject bad-tag 'Invalid C struct tag' --struct 'sqlite3_connection=sqlite3 *' --direct "$id" sqlite3 < api.json
# A second declaration can have the same pointer width and a different struct tag.
reject overlap-count 'Invalid C output positions' --own sample_fill=1 --success sample_fill=0 \
  --buffer 'sample_fill=0,void *,int,16' --struct sample_node=Node \
  --from-clang demo:sample/api@1.0.0 sample 'fill=own<node>' < sample.json
tags=(--struct sample_node=Node --struct sample_info=Info --symbol size=nodeSize
  --buffer 'sample_fill=0,void *,int,16' --own sample_fill=2 --success sample_fill=0)
dx run "$root/main.dx" "${tags[@]}" --from-clang demo:sample/api@1.0.0 sample \
  'size=borrow<node>' 'count=borrow<node>,borrow<info>' 'fill=own<node>' < sample.json > node.wit
grep -Fq '%fill: func(a0: u32) -> result<tuple<list<u8>, %node>, s32>;' node.wit
wasm-tools component wit node.wit --json |
  dx run "$root/main.dx" "${tags[@]}" --direct demo:sample/api@1.0.0 sample > node.h
cat > matching.c <<'C'
#include "sample.h"
#include "node.h"
static void sample_drop_node(Handle *value) { (void)value; }
static void sample_drop_info(struct Info *value) { (void)value; }
C
check_header() {
  "${CC:-cc}" -std=c11 -fsyntax-only -I"$root/share" -isystem "$sdk/include" "$@"
}
check_header matching.c

# Bind a real SQLite destructor and require the declared resource type even for another opaque pointer.
generate_sqlite --own sqlite3_open=1 --success sqlite3_open=0 --from-clang "$id" sqlite3 \
  'open=string,own<connection>' < sqlite.json > open-db.wit
wasm-tools component wit open-db.wit --json |
  generate_sqlite --drop connection=sqlite3_close_v2 --own sqlite3_open=1 --success sqlite3_open=0 \
    --direct "$id" sqlite3 > open.h
printf '%s\n' '#include <sqlite3.h>' '#include "open.h"' > open.c
check_header -isystem "$include" open.c
cat > drop.c <<'C'
typedef struct sqlite3 sqlite3;
int sqlite3_open(const char *, sqlite3 **);
struct other;
RETURN sqlite3_close_v2(ARG);
#include "open.h"
C
check_header -DRETURN=void '-DARG=sqlite3 *' drop.c
for signature in 'int:struct other *' 'void:void *' 'char *:sqlite3 *' 'int:sqlite3 *, int'; do
  if check_header "-DRETURN=${signature%:*}" "-DARG=${signature#*:}" drop.c 2>| drop.err; then
    echo "Unexpectedly accepted destructor $signature" >&2
    exit 1
  fi
  grep -Fq 'Wrong signature for sqlite3_close_v2' drop.err
done

# Keep the function declaration consistent with the typedef even when the range is wrong.
integer=(--integer s32=sample_value)
dx run "$root/main.dx" "${integer[@]}" --from-clang demo:sample/api@1.0.0 sample echo < sample.json > value.wit
wasm-tools component wit value.wit --json |
  dx run "$root/main.dx" "${integer[@]}" --direct demo:sample/api@1.0.0 sample > value.h
cat > echo.c <<'C'
#include <stdint.h>
typedef ITEM sample_value;
sample_value sample_echo(sample_value value);
#include "value.h"
C
check_header -DITEM=int32_t echo.c
for type in uint32_t int16_t int64_t double _Bool 'void *'; do
  if check_header "-DITEM=$type" echo.c 2>| range.err; then
    echo "Unexpectedly accepted $type for s32" >&2
    exit 1
  fi
  grep -Fq 'Expected sample_value to match s32' range.err
done
# An incompatible output type can have the right width and still be the wrong pointer.
outputs=(--out sample_change=0 --out sample_split=0,2)
dx run "$root/main.dx" "${integer[@]}" "${outputs[@]}" \
  --from-clang demo:sample/api@1.0.0 sample change split < sample.json > outputs.wit
wasm-tools component wit outputs.wit --json |
  dx run "$root/main.dx" "${integer[@]}" "${outputs[@]}" --direct demo:sample/api@1.0.0 sample > outputs.h
cat > outputs.c <<'C'
typedef int sample_value;
int sample_change(sample_value *out);
void sample_split(int *left, double scale, ITEM *right);
#include "outputs.h"
C
check_header -DITEM=int outputs.c
if check_header -DITEM=unsigned outputs.c 2> output.err; then
  echo 'Unexpectedly accepted a different output pointer type' >&2
  exit 1
fi
grep -Fq 'Wrong signature for sample_split' output.err
cat > wrong.c <<'C'
struct sample_other;
struct Node;
struct Info;
int nodeSize(struct sample_other *node);
int sample_count(struct Node *node, struct Info *info);
#include "node.h"
C
if check_header wrong.c 2> wrong.err; then
  echo 'Unexpectedly accepted a different resource type' >&2
  exit 1
fi
grep -Fq 'Wrong signature for nodeSize' wrong.err
echo 'Clang to WIT and native SQLite checks passed'
