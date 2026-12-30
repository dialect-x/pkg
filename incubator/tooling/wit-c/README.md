# Native C providers for WIT

Use one [WIT interface](https://component-model.bytecodealliance.org/design/wit.html) for a dX component and the C library that implements its imports.
dX generates the guest adapters and this package generates the host callbacks for the [Wasmtime component linker](https://docs.wasmtime.dev/c-api/component_2linker_8h.html).
The C implementation deals with named operations, typed values and ordinary pointers.
The [runtime](share/wit.h) keeps those pointers on the host and runs the resource destructors.

## Run the example

Use [the collection toolchain](../../../README.md#find-a-package), wasm-tools 1.264.0, a C11 compiler and the Wasmtime 48 C API with component and WASI support.
Run these commands from the collection root.

```sh
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
dx test incubator/tooling/wit-c
bash incubator/tooling/wit-c/tools/test-host.sh
```

The [example](example/buffer.wit) lets a [dX command](example/app.dx.in) read a native snapshot after changing its original byte array.
The [provider](example/provider.c) saves a second snapshot through the archive interface.
The guest drops the original and reads the saved copy using the buffer interface.
The guest also asks which buffer operations the provider supports using a set of named flags.
The script checks 26 buffer drops and one archive drop on success.
The batch check borrows two snapshots, including one twice, and reads the three copies after dropping both originals.
Injecting a failure after copying must still release all five snapshots.
A separate case traps after the guest drops the original and leaves the saved copy for teardown.
With AddressSanitizer and UndefinedBehaviorSanitizer installed, repeat the last command with `--sanitize`.

The same command can run with a [C implementation](example/environment.c) of [WASI CLI environment 0.2.6](https://github.com/WebAssembly/wasi-cli/blob/v0.2.6/wit/environment.wit).
The script runs `./example --isolated test.wasm` to supply fixed arguments, key-value pairs and a working directory.
The guest checks those values and sends the pairs through the buffer provider.

## Generate a provider

Select the exact interface name, including its version, and a short C prefix.
The [generator](main.dx) reads the JSON produced by `wasm-tools component wit`.
Generate into an empty build directory so a failed pipeline cannot overwrite a working header.

```sh
set -euCo pipefail
root=$PWD/incubator/tooling/wit-c
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
wasm-tools component wit "$root/example/buffer.wit" --json > "$work/buffer.json"
dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf size=measure < "$work/buffer.json" > "$work/buffer.h"
dx run "$root/main.dx" demo:buffer/archive@1.0.0 arc demo:buffer/buffer@1.0.0=buf \
  < "$work/buffer.json" > "$work/archive.h"
wasm-tools component wit "$root/example/cli.wit" --json |
  dx run "$root/main.dx" wasi:cli/environment@0.2.6 env > "$work/environment.h"
cc -std=c11 -O2 -isystem "$WASMTIME_C_API/include" -I"$root/share" -I"$work" \
  "$root/example/provider.c" "$root/example/environment.c" \
  "$root/share/wit.c" "$root/share/wit-command.c" \
  -L"$WASMTIME_C_API/lib" -Wl,-rpath,"$WASMTIME_C_API/lib" -lwasmtime -o "$work/host"
```

Regenerate all headers and rebuild providers with the same runtime revision when upgrading.
The internal resource descriptor now records the declaring interface for imports.

Include each generated header in one C file and implement its static declarations there.
The [buffer provider](example/provider.c) defines `measure` before including the header so `size` can pass the borrowed snapshot straight to it.
For example, the WIT method `snapshot.find` takes an optional range and returns an optional offset.

```c
static buf_option_u32 buf_snapshot_find(wit_call *c, buf_snapshot *arg_self,
                                        uint8_t arg_value, buf_option_span arg_within);
```

Read `arg_within.value` only when `arg_within.present` is true.
The [implementation](example/provider.c) searches the whole snapshot for an absent range and no bytes for a present range of length zero.
Return `(buf_option_u32){true, 0}` for a match at offset zero or `(buf_option_u32){0}` for no match.
For a WIT `result`, return true for success or false for failure and fill the corresponding output pointer.
An empty arm omits its pointer.
The compiler checks the C implementation against the header.

For a WIT `enum`, use `WIT_ENUM_VALUES(type, prefix)` to initialize a table when the library uses a shared prefix.
The [SQLite provider](../../vendor/sqlite/share/provider.c) maps statement counters this way.

```c
static const int counters[] = WIT_ENUM_VALUES(sql_counter, SQLITE_STMTSTATUS_);
```

Look up the native value with `counters[metric]` for a decoded `sql_counter`.
The generator joins the prefix to the uppercase case name with underscores in place of hyphens.
For example, `vm-step` selects `SQLITE_STMTSTATUS_VM_STEP` and `memused` selects [the value 99](https://www.sqlite.org/c3ref/c_stmtstatus_counter.html).
The C compiler checks every constant when the table is used.
Keep an explicit table for irregular spellings such as [`will-need` and `MADV_WILLNEED`](../../io/mapped-file/share/provider.c).

For a WIT `flags` type, combine the generated constants with bitwise operators.
For example, this callback selects supported features from the caller’s request.

```c
static buf_feature buf_available(wit_call *call, buf_feature requested) {
  (void)call;
  return requested & (buf_feature_byte_ranges | buf_feature_labels);
}
```

The first declared flag occupies bit zero.
The C provider and dX guest support 1 to 32 flags per set, including an empty selection.
The host maps names to bits in declaration order and rejects undeclared result bits.

The [environment interface](example/cli.wit) has three functions.
The generator translates their WIT return types into these C declarations.

```c
static env_list_tuple_string_string env_get_environment(wit_call *c);
static env_list_string env_get_arguments(wit_call *c);
static env_option_string env_initial_cwd(wit_call *c);
```

For `get-environment`, return a slice of `env_tuple_string_string` values.
Each pair holds the name in `f_0` and the value in `f_1`.
The key and value use separate lengths, so an empty value or an embedded `=` needs no escaping.

To build a guest, [declare a component target](example/lib.dx.in) with a [world](example/app.wit) that imports the same interface.
Run `dx deps --wit --target app --write-adapters app` and `dx build --target app -o app.wasm` in the guest project.
The [complete build](tools/test-host.sh) stages the sources in a temporary directory and verifies the imports and exports of the resulting component.

The `--functions` mode prints the linker names of a supported interface, including the resource name for each constructor, method and static function.
Compare the contract with an independent command to see which operations the compiler retained.

```sh
wasm-tools component wit "$root/example/buffer.wit" --json |
  dx run "$root/main.dx" --functions demo:buffer/buffer@1.0.0
```

## Start from a C header

Use Clang's [API extractor](https://llvm.org/devmtg/2022-11/slides/QuickTalk6-clang-extract-api.pdf) to select functions from a library header.
The following commands create an interface for six SQLite calls and generate the native provider from it.
Set `root` to the absolute directory containing this README and `header` to the absolute path of `sqlite3.h`.
Run the commands in a fresh build directory with the same include paths and defines as the host build.

```sh
id=demo:sqlite/build@1.0.0
clang -std=c11 -Werror=strict-prototypes -extract-api -x c-header "$header" -o api.json
dx run "$root/main.dx" --symbol version=sqlite3_libversion \
  --from-clang "$id" sqlite3 version=string libversion-number threadsafe \
  'compileoption-get=option<string>' compileoption-used=string strlike=string,string < api.json > build.wit
wasm-tools component wit build.wit
wasm-tools component wit build.wit --json | \
  dx run "$root/main.dx" --symbol version=sqlite3_libversion --direct "$id" sqlite3 > build.h
```

`--from-clang` reads a C symbol graph and emits only the requested functions in the order given.
By default, `libversion-number` selects `sqlite3_libversion_number`.
Use `--symbol FUNCTION=SYMBOL` before both commands when the public name differs or a library has no common prefix.
Here `version=string` declares a WIT function named `version` that borrows the string returned by `sqlite3_libversion`.
The header checks that exact C declaration and keeps the `sqlite3` prefix for the generated provider.
The caller supplies the package, interface and version.
The generator escapes WIT identifiers with `%` and uses positional argument names so an unnamed C parameter keeps its place.
The first `wasm-tools` command prints the canonical WIT.
Review it before using it as a public contract.

Use a bare function name for fixed-width integers, `int`, `unsigned int`, Boolean and floating-point values or a void return.
The C compiler checks the resulting prototypes against the header, including the assumption that `int` matches `int32_t` on the target.
Give the pointer choices after `=` in C declaration order, starting with the return value.
Omit [scalar outputs](#return-scalar-output-parameters) and [output buffers](#return-a-byte-buffer) from those choices.

| C declaration | Selection | Required lifetime and meaning |
| --- | --- | --- |
| `const char *` | `string` | Borrows non-null, NUL-terminated UTF-8. |
| `const char *` | `option<string>` | Allows a null pointer for absence. |
| `char *` return marked with `--free` | `string` or `option<string>` | Copies and releases an [allocated string](#return-an-allocated-string). |
| `const char **` marked with `--out` | `string` or `option<string>` | Receives a [borrowed string](#return-borrowed-strings) through a writable slot. |
| `const uint8_t *` followed by `size_t` or an [explicit byte range](#borrow-a-byte-range) | `list<u8>` | Borrows a read-only byte range for the call. |
| Writable pointer and byte count marked with `--buffer` | Omit | Accepts a `u32` length and returns that many bytes on success. |
| `prefix_name *` argument or a mapped struct pointer | `borrow<name>` | Borrows a non-null [resource](#borrow-a-native-handle) for the call. |
| `prefix_name *` return or a mapped struct pointer | `own<name>` or `option<own<name>>` | Transfers a [new handle](#return-a-handle-directly) directly. |
| `prefix_name **` or a mapped struct double pointer marked with `--own` | `own<name>` or `option<own<name>>` | Returns a [new handle](#return-a-native-handle) through a writable slot. |

For instance, `'lookup=option<string>,string,list<u8>'` selects a nullable string result, a required string input and a byte span.
Check the library's documentation for ownership, encoding and buffer length requirements.
A string result must remain readable until the binding copies it.
The C library must not retain any input pointer.
Use [typed callbacks](#construct-a-resource) for other ownership conventions or to translate errors.
The importer rejects array parameters, variadic functions, callbacks and unrecognized types.
For example, the [SQLite provider](../../vendor/sqlite) represents a connection as a WIT resource and decides how to close it.
If any selected declaration fails, the command reports the problem on standard error and emits no partial WIT.

Run `bash "$root/tools/test-clang.sh" "$header"` with SQLite's [compile option diagnostics](https://www.sqlite.org/c3ref/compileoption_get.html) enabled to build a [dX client](tools/clang-call.dx.in) and run it against the installed library.
Set `CLANG` to choose the API extractor and `CC` to choose the host compiler.
From dX, pass the parsed symbol graph, interface identifier, prefix and selection array to `clang/interface`.
Supply the same optional map of WIT names to C names as `:symbols` to `clang/interface` and `binding/direct-header`.
Use the WIT spelling without `%` as the key and the exact C name for any `--out` mapping.
The generator rejects unused entries and invalid C symbols.

### Use a library's integer typedefs

[SQLite's 64-bit integer types](https://www.sqlite.org/c3ref/int64.html) can have the same range as `int64_t` and `uint64_t` while using different C types.
For example, on a platform where `int64_t` is `long`, the compiler can reject a function pointer expecting `long long`.
Pass `--integer WIT_TYPE=C_TYPEDEF` before each mode to keep the WIT portable and check the actual C declaration.
Use the same `api.json` extracted above.

```sh
id=demo:sqlite/values@1.0.0
dx run "$root/main.dx" --integer s64=sqlite3_int64 --integer u64=sqlite3_uint64 \
  --from-clang "$id" sqlite3 'bind-int64=borrow<stmt>' 'column-int64=borrow<stmt>' \
  'bind-zeroblob64=borrow<stmt>' < api.json > values.wit
wasm-tools component wit values.wit --json |
  dx run "$root/main.dx" --integer s64=sqlite3_int64 --integer u64=sqlite3_uint64 \
    --direct "$id" sqlite3 > values.h
```

The importer uses the selected typedef name to emit a WIT integer.
The host compiler checks the typedef's signedness and range against the standard C integer limits and checks the complete function prototype.
Compile the generated header after the library header on each target.
Use an unqualified typedef of a standard signed or unsigned integer with the exact range of the selected 8, 16, 32 or 64-bit WIT type.

A mapping applies to all direct parameters and results of that WIT type in one interface, including WIT aliases.
For a function with an incompatible declaration, use a typed callback or a separate interface.
Typed callbacks retain the fixed-width C types.
Each mapping must be used and each C typedef and WIT integer can appear only once.
From dX, supply the same map as `:integers` to `clang/interface`, `binding/direct-header` or `binding/header`.

### Borrow a byte range

A direct `list<u8>` occupies two adjacent C parameters, a read-only pointer and a byte count.
The default pair is `const uint8_t *, size_t`.
Use `--bytes SYMBOL=TYPES` to specify the exact C types when the library uses a different declaration.
The pointer can be `const uint8_t *` or `const void *` and the count can be `size_t` or `int`.
For an `int` count the generated callback traps on lengths above `INT_MAX` before packing the list or invoking C.

For example, [`sqlite3_blob_write`](https://www.sqlite.org/c3ref/blob_write.html) takes a blob handle, a `const void *`, an `int` byte count and an `int` offset.
Reuse the [Clang graph](#start-from-a-c-header) and pass the same mapping to both commands.

```sh
id=demo:sqlite/api@1.0.0
dx run "$root/main.dx" --bytes 'sqlite3_blob_write=const void *, int' --success sqlite3_blob_write=0 \
  --from-clang "$id" sqlite3 'blob-write=borrow<blob>,list<u8>' 'blob-bytes=borrow<blob>' < api.json > blob.wit
wasm-tools component wit blob.wit --json |
  dx run "$root/main.dx" --bytes 'sqlite3_blob_write=const void *, int' --success sqlite3_blob_write=0 \
    --direct "$id" sqlite3 > blob.h
```

The guest calls `blob-write: func(a0: borrow<blob>, a1: list<u8>, a2: s32) -> result<_, s32>`.
The [provider](tools/clang-call.c) opens the handle and defines its destructor.
To read the bytes back, add an [output buffer](#return-a-byte-buffer).

For multiple input byte lists, specify every read-only pointer and count in declaration order in one mapping.
Omit scalar parameters, borrowed handles and output positions from that mapping.
From dX, pass a map from C symbols to the same comma-separated type strings as `:bytes` to `clang/interface`, `binding/direct-header` or `binding/header`.

### Return a byte buffer

Use `--buffer SYMBOL=POSITION,POINTER,COUNT,LIMIT` with [`--success`](#check-a-c-status-before-reading-outputs) when a function fills a caller-provided buffer.
For example, [`sqlite3_blob_read`](https://www.sqlite.org/c3ref/blob_read.html) takes a blob handle, a destination, a byte count and an offset.
The following binding allows at most 64 KiB per call.

```sh
id=demo:sqlite/api@1.0.0
dx run "$root/main.dx" --buffer 'sqlite3_blob_read=1,void *,int,65536' --success sqlite3_blob_read=0 \
  --from-clang "$id" sqlite3 'blob-read=borrow<blob>' < api.json > read.wit
wasm-tools component wit read.wit --json |
  dx run "$root/main.dx" --buffer 'sqlite3_blob_read=1,void *,int,65536' --success sqlite3_blob_read=0 \
    --direct "$id" sqlite3 > read.h
```

The guest calls `blob-read: func(a0: borrow<blob>, a1: u32, a2: s32) -> result<list<u8>, s32>`.
The two integer arguments are the requested length and the offset in the blob.
The [client](tools/clang-call.dx.in) checks a range containing zero and high bytes and reads a saved result after closing the handle.

Count native parameters from zero.
The pointer must be `void *` or `uint8_t *` followed immediately by `int` or `size_t`.
The count type here supplies the native declaration even when the interface maps ordinary `u32` values with `--integer`.
Set a positive byte limit up to 2,147,483,647 that fits the native count type.
A larger request traps before the binding allocates the buffer or calls C.
The host supplies a non-null, zero-initialized destination even for a zero-length request.
The C function may write at most the requested number of bytes and must never retain the pointer.
On success the guest receives the entire requested length, including any unwritten zeroes.
On failure it receives only the original status code.
Use a typed callback for a short read whose actual length comes from the library.

Each function can have one output buffer.
For additional [outputs](#return-scalar-output-parameters), list only their positions in `--out` and place the byte list in native output order in the WIT tuple.
For example, the [mixed provider](tools/string-call.c) uses `--out pad=2,5` and `--buffer 'pad=3,uint8_t *,size_t,4'` to produce `tuple<s32, list<u8>, u32>`.
From dX, pass the same map of C symbols to comma-separated buffer specifications as `:buffers` to `clang/interface`, `binding/direct-header` or `binding/header`.

### Return scalar output parameters

[SQLite's status function](https://www.sqlite.org/c3ref/status.html) returns a status code and writes two 64-bit counters through pointers.
Use `--out C_SYMBOL=POSITIONS` before both commands so the guest receives all three values.
Reuse the Clang `api.json` from the first example.

```sh
id=demo:sqlite/counters@1.0.0
dx run "$root/main.dx" --integer s64=sqlite3_int64 --out sqlite3_status64=1,2 \
  --from-clang "$id" sqlite3 status64 < api.json > counters.wit
wasm-tools component wit counters.wit --json |
  dx run "$root/main.dx" --integer s64=sqlite3_int64 --out sqlite3_status64=1,2 \
    --direct "$id" sqlite3 > counters.h
```

The generated WIT keeps the operation and reset flag as inputs.

```wit
status64: func(a0: s32, a1: s32) -> tuple<s32, s64, s64>;
```

Check the status code before using the current and high-water values.
SQLite defines which counters are meaningful for [each operation](https://www.sqlite.org/c3ref/c_status_malloc_count.html).
The provider zero-initializes each temporary in its native type and passes its address only for the duration of the call.
An unwritten zero carries no validity information.

Count C parameters from zero in increasing order.
A byte span still occupies two positions for its pointer and length.
List the scalar and borrowed string outputs of one function in a single mapping.
Omit scalar outputs from the pointer type choices.
Use the native symbol even when selecting a different WIT name in a mixed header.
From dX, supply the same map of C symbols to position arrays as `:outputs` to `clang/interface`, `binding/direct-header` or `binding/header`.

For a handwritten WIT tuple, put the C return value first unless it is `void`, then each output in declaration order.
Use a single WIT value for one output of a `void` function and a flat tuple for multiple values.
In the dX guest, match two values as a pair and use fields such as `item-0` and `item-1` for longer tuples.
Mark a scalar output only when the library writes one Boolean, integer or floating-point value.
For every output, the function must neither read the initial value nor retain the slot's address.
The compiler checks the prototype but cannot infer the pointer's purpose.
Use [`--own`](#return-a-native-handle) for a new resource and a typed callback for input/output parameters.

### Check a C status before reading outputs

For a function with one successful return code, pass `--success SYMBOL=CODE` to both `--from-clang` and the header generator.
Use the native symbol and a signed 32-bit decimal code.
For example, adding `--success sqlite3_status64=0` to both commands above gives this signature.

```wit
status64: func(a0: s32, a1: s32) -> result<tuple<s64, s64>, s32>;
```

The binding compares the C return value with the selected code before reading any output.
On failure the binding ignores ordinary outputs and cleans up any [new handle](#return-a-native-handle).
On success, the guest gets the outputs in declaration order.
Use `result<_, s32>` for no outputs, `result<T, s32>` for one and a tuple for several.
On failure, the guest gets the original signed code even if the function left every slot untouched.
The C return type must map to `s32`.
For a handwritten WIT result, supply the same mapping to the header generator.
In dX, pass a map of C symbols to success codes as `:success` to `clang/interface`, `binding/direct-header` or `binding/header`.

Leave the return value separate when several codes signify success.
For example, [SQLite stepping](https://www.sqlite.org/c3ref/step.html) can produce either a row or the end of the query.

### Return borrowed strings

A `const char **` output can receive one borrowed, NUL-terminated UTF-8 string.
Include its position in `--out` and choose `string` or `option<string>` in the same order as the other borrowed pointers.
The generated binding starts each slot at `NULL` and copies the string before releasing the inputs.
When the binding reads an output, an unwritten slot or a null pointer yields `none` for an optional string and traps for a required one.
An empty string remains present.

For example, [SQLite column metadata](https://www.sqlite.org/c3ref/table_column_metadata.html) returns the declared type and collation through two pointers, followed by three integer flags.
Reuse the extracted `api.json` and [bind the connection](#borrow-a-native-handle) to `struct sqlite3`.

```sh
id=demo:sqlite/metadata@1.0.0
dx run "$root/main.dx" --struct sqlite3_connection=sqlite3 --out sqlite3_table_column_metadata=4,5,6,7,8 \
  --success sqlite3_table_column_metadata=0 --from-clang "$id" sqlite3 \
  'table-column-metadata=borrow<connection>,option<string>,string,string,option<string>,option<string>' \
  < api.json > metadata.wit
wasm-tools component wit metadata.wit --json |
  dx run "$root/main.dx" --struct sqlite3_connection=sqlite3 --out sqlite3_table_column_metadata=4,5,6,7,8 \
    --success sqlite3_table_column_metadata=0 --direct "$id" sqlite3 > metadata.h
```

The [guest](tools/clang-call.dx.in) checks the status and the copied strings after a second metadata call.
SQLite guarantees the original strings only until the next SQLite API call.
Without `--success`, every written string must stay readable through conversion even on failure.
Use a typed callback for output slots that need a release, arrays of pointers or strings with a separate length.

### Return an allocated string

Use `--free SYMBOL=DEALLOCATOR` for a function that returns a new, NUL-terminated UTF-8 string as `char *`.
Choose `string` for a required result or `option<string>` when the function can return `NULL`.
A null pointer traps for a required result and becomes `none` for an optional result.
A non-null empty string is present.

For example, [SQLite](https://www.sqlite.org/c3ref/expanded_sql.html) lends the caller the original SQL and allocates a fresh string for the SQL with bound parameters expanded.
Only the expanded text needs [`sqlite3_free`](https://www.sqlite.org/c3ref/free.html).
Reuse the Clang graph in `api.json`.

```sh
id=demo:sqlite/api@1.0.0
release=(--free sqlite3_expanded_sql=sqlite3_free)
dx run "$root/main.dx" "${release[@]}" --from-clang "$id" sqlite3 \
  'expanded-sql=option<string>,borrow<stmt>' 'sql=option<string>,borrow<stmt>' < api.json > text.wit
wasm-tools component wit text.wit --json |
  dx run "$root/main.dx" "${release[@]}" --direct "$id" sqlite3 > text.h
```

Pass the mapping to both commands because WIT records the guest type and omits native allocation details.
The generated header checks that the function returns `char *` and that the deallocator takes `char *` or `void *` and returns `void`.
The provider must declare both before including the header.
The compiler can check the types but only the library contract identifies the matching deallocator.

The binding copies the return value and any [borrowed outputs](#return-borrowed-strings) before calling the deallocator once on a non-null return.
It also releases the string when conversion fails on invalid UTF-8.
It never passes `NULL` to the deallocator.
Use a typed callback if the deallocator needs extra arguments or an output parameter also needs a release.

### Borrow a native handle

For a parameter such as `sqlite3_stmt *`, select `borrow<stmt>` with the prefix `sqlite3`.
The generator emits one WIT resource for the struct and reuses it across functions.
The C name defaults to the interface prefix, an underscore and the resource name with hyphens changed to underscores.
Use `--struct PREFIX_RESOURCE=TAG` when the native struct has a different tag.
For example, `sqlite3_get_autocommit` takes `sqlite3 *`.
The following commands call that resource `connection` in WIT and bind the generated C type `sqlite3_connection` to `struct sqlite3`.

```sh
api=demo:sqlite/api@1.0.0
dx run "$root/main.dx" --struct sqlite3_connection=sqlite3 --from-clang "$api" sqlite3 \
  'get-autocommit=borrow<connection>' 'db-readonly=borrow<connection>,string' \
  'column-count=borrow<stmt>' 'column-name=option<string>,borrow<stmt>' \
  'bind-parameter-index=borrow<stmt>,string' < api.json > api.wit
wasm-tools component wit api.wit --json |
  dx run "$root/main.dx" --struct sqlite3_connection=sqlite3 --direct "$api" sqlite3 > api.h
```

The C tag stays out of the WIT.
Pass the same mapping when generating each provider that uses this resource, including a provider that imports it under another name.
The key always uses the declaring provider's prefix and original resource name.
Repeat `--struct` before the mode for additional mappings.
Each key must refer to a used resource and each resulting struct tag must be distinct.
From dX, pass a map from prefixed names to tags as `:structs` to `clang/interface`, `binding/direct-header` or `binding/header`.

Clang must identify a pointer to the named struct.
Both `struct sqlite3_stmt *` and the equivalent `sqlite3_stmt *` typedef work.
With an explicit mapping, the importer also follows a single `typedef struct Tag Alias;` when the symbol graph includes that declaration.
For example, LibYAML declares `yaml_emitter_t` with the tag `yaml_emitter_s`.
Use `--struct yaml_emitter=yaml_emitter_s` and select `'emitter-set-width=borrow<emitter>'` with the prefix `yaml`.
A numeric typedef, a qualified alias and a pointer alias cannot stand in for the struct.
Never select a borrow for a function that frees a handle, takes ownership or saves the pointer.
C prototypes alone cannot express that distinction.

The [complete example](tools/test-clang.sh) generates bindings for SQLite connections, prepared statements and incremental blob handles.
The [dX client](tools/clang-call.dx.in) opens two independent databases, checks that a SQL error stays on one connection and runs a query on the other.
It sets a row ID above 2⁵³ on one connection and verifies that the other connection is unaffected.
It checks [statement memory](https://www.sqlite.org/c3ref/c_dbstatus_options.html) and the [checkpoint counts](https://www.sqlite.org/c3ref/wal_checkpoint_v2.html) of the in-memory database.
It binds both signed 64-bit limits, tests an oversized zero-filled blob and [steps](https://www.sqlite.org/c3ref/step.html) through a six-column result.

The `api` interface binds [blob opening](https://www.sqlite.org/c3ref/blob_open.html) and database opening [directly](#return-a-native-handle).
The `database` interface borrows a connection and returns a statement from `api`.
The [provider](tools/clang-call.c) keeps a typed callback for `prepare-first` because empty SQL can succeed without producing a statement.
A failure preserves SQLite's result code.
Drop the [statements](https://www.sqlite.org/c3ref/finalize.html) before [closing](https://www.sqlite.org/c3ref/close.html) their connection.
The guest writes binary data, checks that an out-of-range write fails and reads the stored bytes back through SQL.
The host checks both string builder results and counts four statement finalizations, one blob close and three connection closes including a failed open.

### Return a handle directly

Select `own<name>` when a C function returns a pointer that the caller must release.
Choose `option<own<name>>` if a null pointer means absence.
The WIT result is `name` or `option<name>`.
In either case a non-null result transfers one handle to the guest.
A missing required handle traps.

For example, [`sqlite3_str_new`](https://sqlite.org/c3ref/str_new.html) borrows a connection and returns a string builder.
Reuse the Clang graph in `api.json` to open a connection and create builders from it.

```sh
api=demo:sqlite/builders@1.0.0
options=(--struct sqlite3_connection=sqlite3 --own sqlite3_open=1 --success sqlite3_open=0)
dx run "$root/main.dx" "${options[@]}" --from-clang "$api" sqlite3 \
  'open=string,own<connection>' 'str-new=own<str>,borrow<connection>' \
  'str-appendall=borrow<str>,string' 'str-length=borrow<str>' > builders.wit < api.json
wasm-tools component wit builders.wit --json |
  dx run "$root/main.dx" "${options[@]}" --drop connection=sqlite3_close_v2 --direct "$api" sqlite3 > builders.h
```

Include `sqlite3.h` before `builders.h` and [bind the connection destructor](#bind-a-resource-destructor) directly.
Define the builder destructor by hand because it also releases the buffer.
[Finishing the builder](https://sqlite.org/c3ref/str_finish.html) releases the handle and yields a buffer for SQLite to free.

```c
static void sqlite3_drop_str(sqlite3_str *builder) {
  sqlite3_free(sqlite3_str_finish(builder));
}
```

The [guest](tools/clang-call.dx.in) and [provider](tools/clang-call.c) check two independent builders on one connection.
The C compiler checks the pointer type.
Read the library contract before transferring ownership.
Returning a borrowed pointer as an owned handle would let the guest destroy another owner's object.
Use a typed callback when a child must keep its parent alive, a null pointer carries an error or the operation also writes outputs.

### Return a native handle

Use `--own SYMBOL=POSITION` with [`--success`](#check-a-c-status-before-reading-outputs) for a C function that writes one new handle through a struct double pointer.
The zero-based position counts native parameters.
Choose `own<name>` for a required pointer or `option<own<name>>` if a successful call can leave the slot null.
Use `name` or `option<name>` in the WIT success type.

For example, [`sqlite3_open`](https://www.sqlite.org/c3ref/open.html) takes a filename and a `sqlite3 **`.
Reuse the Clang graph in `api.json` and the [struct mapping](#borrow-a-native-handle) for a connection.

```sh
api=demo:sqlite/api@1.0.0
open=(--struct sqlite3_connection=sqlite3 --own sqlite3_open=1 --success sqlite3_open=0)
dx run "$root/main.dx" "${open[@]}" --from-clang "$api" sqlite3 'open=string,own<connection>' < api.json > open.wit
wasm-tools component wit open.wit --json |
  dx run "$root/main.dx" "${open[@]}" --drop connection=sqlite3_close_v2 --direct "$api" sqlite3 > open.h
```

```wit
resource connection;
open: func(a0: string) -> result<connection, s32>;
```

Include `sqlite3.h` before `open.h` to supply both functions.
The binding starts with a null pointer.
On success the guest receives the new handle.
For this required handle a null pointer on success traps.
On failure it passes any non-null handle to the same destructor before returning the original error code.
SQLite can return a connection that [needs closing](https://www.sqlite.org/c3ref/close.html) even when opening the database fails.

Use this mapping only when the slot is always null or a fresh handle that is safe to destroy after the call.
The function must never retain the address of the output slot.
Use a typed callback if failure can leave an unspecified pointer or more than one output needs a destructor.
In dX, supply the position map as `:owned` and the success code map as `:success` to `clang/interface`, `binding/direct-header` or `binding/header`.

Combine `--own` with [`--out`](#return-scalar-output-parameters) or [`--buffer`](#return-a-byte-buffer) for additional outputs.
Keep the positions disjoint and put all fields of the success tuple in native parameter order.
The binding converts the other fields before transferring the handle.
If a conversion fails, the binding destroys the handle.

For example, [SQLite's prepare function](https://www.sqlite.org/c3ref/prepare.html) returns the unused part of the SQL as well as a statement.
A comment alone succeeds without producing a statement.
The [example provider](tools/clang-call.c) fixes the native byte count at `-1` so SQLite reads through the first NUL.
This leaves the statement at position 2 and the borrowed tail at position 3 in `prepare_first`.

```wit
prepare-first: func(db: borrow<connection>, sql: string) -> result<tuple<option<stmt>, string>, s32>;
```

The [header generation command](tools/test-clang.sh) uses `--own prepare_first=2 --out prepare_first=3 --success prepare_first=0`.
The [guest](tools/clang-call.dx.in) drops the first statement and prepares the second from the copied tail.

### Bind a resource destructor

Use `--drop RESOURCE=SYMBOL` when generating the C header for the interface that declares the resource.
For example, `--drop connection=sqlite3_close_v2` uses [SQLite’s deferred close](https://www.sqlite.org/c3ref/close.html) even if the guest still holds statements.
The WIT name stays `connection` when `--struct` changes its C tag.
An interface that imports the resource uses its owner's destructor.

Declare the function before including the header.
For a resource represented by `T *`, the C compiler checks for `void release(T *)` or `int release(T *)`.
WIT drops discard the status, so the function must consume the handle even on error.
For instance, [`sqlite3_blob_close`](https://www.sqlite.org/c3ref/blob_close.html) always closes the handle, while `sqlite3_close` can leave a busy connection open.
Expose a separate operation when callers need to see a status or retry the operation.
The [builder example](#return-a-handle-directly) combines a direct destructor with a handwritten one.

Use `--drop` with either a mixed header or `--direct`.
Omit it during Clang extraction because the WIT declaration is unchanged.
From dX, supply the name map as `:drops` to `binding/header` or `binding/direct-header`.

## Call existing C functions directly

Use `--direct` when each function in an interface already has a matching C prototype.
The generated callbacks check each declaration with C11 `_Generic` and call the function without a `wit_call *` argument.
Use `binding/direct-header` for the same operation from dX.

For example, this interface selects four functions from the [SQLite C API](https://www.sqlite.org/c3ref/funclist.html).
Use a build with [compile option diagnostics](https://www.sqlite.org/c3ref/compileoption_get.html) enabled.

```wit
package demo:sqlite@1.0.0;

interface build {
  type option-index = s32;
  libversion-number: func() -> s32;
  threadsafe: func() -> s32;
  compileoption-get: func(index: option-index) -> option<string>;
  compileoption-used: func(name: string) -> s32;
}
```

Save it as `build.wit` in a fresh build directory.
With `root` set to the absolute path of this package, run the following command there.

```sh
wasm-tools component wit build.wit --json |
  dx run "$root/main.dx" --direct demo:sqlite/build@1.0.0 sqlite3 > build.h
```

Include the library header before the generated bindings.

```c
#include <sqlite3.h>
#include "build.h"
#include "wit-command.h"

int main(int argc, char **argv) {
  const wit_provider provider = {&sqlite3_interface, NULL};
  return wit_command(argc, argv, &provider, 1);
}
```

Link the host with SQLite, Wasmtime and the two [runtime](share) source files.
The compiler checks that `sqlite3_libversion_number` and `sqlite3_threadsafe` return a type compatible with `int32_t` on the target.
The [thread safety function](https://www.sqlite.org/c3ref/threadsafe.html) reports the library's compile-time setting.
Call `compileoption-get` with successive indices from zero until `sqlite3_compileoption_get` returns `NULL`.
The guest receives `none` at that point.
Use `compileoption-used` to check one name directly.

Direct mode accepts Boolean, integer, floating-point, character, string and optional string parameters and at most one such return value.
Inputs can also be byte lists or borrowed resources.
A resource or optional resource result takes ownership of a [returned pointer](#return-a-handle-directly).
Use `--own` for a [handle written through a double pointer](#return-a-native-handle) and `--buffer` for a [bounded byte result](#return-a-byte-buffer).
Use `--out` for additional [scalar values](#return-scalar-output-parameters) or [borrowed strings](#return-borrowed-strings).
Use [`--success`](#check-a-c-status-before-reading-outputs) to map a signed status and its outputs to a WIT result.
Both direct modes follow WIT type aliases to their underlying values before checking the C prototype.
In whole-interface `--direct` mode every type must have a direct representation.
Each resource must be local to the interface and appear as a borrow or an owned result.
[Bind its destructor](#bind-a-resource-destructor) or define the generated callback after the header.
The generator emits the resource's struct declaration and leaves scalar aliases to the library header.

For a mixed interface, pass `FUNCTION=SYMBOL` for each freestanding function, constructor, static function or method that should call C directly.
Use the exact linker name, such as `'[constructor]row=new_row'` or `'[static]row.find=find_row'`.
For example, `'[method]stmt.readonly=sqlite3_stmt_readonly'` borrows the receiver as the first C argument.
The remaining operations use the usual typed callbacks.
The [host builder](../wasi-host/share/build-host.sh) uses this command for SQLite.

```sh
wasm-tools component wit "$root/../../vendor/sqlite/wit" --json |
  dx run "$root/main.dx" --integer s64=sqlite3_int64 --out sqlite3_status64=1,2 \
    dx:sqlite/database@0.1.0 sql \
    version=sqlite3_libversion version-number=sqlite3_libversion_number \
    source-id=sqlite3_sourceid threadsafe=sqlite3_threadsafe error-string=sqlite3_errstr \
    memory-used=sqlite3_memory_used memory-highwater=sqlite3_memory_highwater status64=sqlite3_status64 > sqlite.h
```

From dX, pass the same name pairs to `binding/header` as a map using `:direct`.
For `sqlite3_status64`, supply the [integer typedef](#use-a-librarys-integer-typedefs) and [output positions](#return-scalar-output-parameters) using `:integers` and `:outputs`.
Use each WIT function name exactly once and spell the C name as an ASCII identifier starting with a letter.
The prefixes `wit_` and `wcb_` belong to the runtime and generator.
The named function must have a visible declaration.
Use typed callbacks for constructors, static functions, other ownership transfers and lists other than the supported byte ranges.
Aggregates and `result` values need callbacks unless the [output](#return-scalar-output-parameters) or [status](#check-a-c-status-before-reading-outputs) mappings cover them.

Use [`--bytes`](#borrow-a-byte-range) when the C function borrows byte ranges with different native types.
For example, `matches: func(data: list<u8>, offset: u32, part: list<u8>) -> bool` can call this [C function](tools/string-call.c) with `--bytes 'matches=const uint8_t *, int, const void *, size_t'` before the interface name and `matches=matches` after the prefix.

```c
bool matches(const uint8_t *data, int length, uint32_t offset, const void *part, size_t count);
```

The binding packs the bytes in temporary storage and borrows them for the call.
The pointer is non-null even when the count is zero.
Read only the declared bytes and copy them if they must survive the call.
Embedded NUL and arbitrary non-UTF-8 bytes pass through unchanged.
The [dX caller](tools/string-call.dx.in) supplies three arguments and the generated callback passes five to C.

By default a direct `string` uses `const char *` in either direction.
The binding copies the input to a NUL-terminated buffer for the call and traps on embedded NUL before invoking C.
The result must be a borrowed, NUL-terminated UTF-8 string valid through the return conversion.
It can point into the input.
The binding copies the result before releasing the arguments and traps on a null return or invalid UTF-8.
For a nullable `const char *` parameter or result, use `option<string>`.
Only `NULL` maps to `none`.
A non-null pointer to an empty string maps to `some("")`.
Present strings follow the same copying and validation rules as required strings.
Use [`--free`](#return-an-allocated-string) for an allocated `char *` return.
Use a typed callback for text that can contain NUL or any other option type.

The [Layout example](../../../tools/README.md#use-the-same-c-function-on-the-host-and-in-wasm) uses a single C implementation with both generators.

## Construct a resource

In a [WIT resource](https://component-model.bytecodealliance.org/design/wit.html#resources), a constructor returns an owned handle.
Only instance methods take an implicit borrowed receiver.
A static function can still accept explicit borrowed parameters.

For the [snapshot example](example/buffer.wit) the generated C declarations include the following functions.

```c
static buf_snapshot *buf_new_snapshot(wit_call *c, wit_string arg_text);
static buf_stats buf_snapshot_counts(wit_call *c);
static void buf_drop_snapshot(buf_snapshot *value);
```

Use the constructor to capture the UTF-8 bytes of text, including any embedded NUL.
Use the free function `copy` to capture arbitrary bytes.
The host takes ownership of the pointer returned by `buf_new_snapshot` and passes it to `buf_drop_snapshot` once.
A null pointer traps.
`buf_snapshot_counts` has no snapshot argument and can run before the first constructor call.

A fallible constructor such as `constructor(text: string) -> result<snapshot, string>;` would generate a different declaration.

```c
static bool buf_new_snapshot(wit_call *c, wit_string arg_text, buf_snapshot **out, wit_string *error);
```

Set `*out` to a new resource and return `true` on success.
Set `*error` and return `false` to report an ordinary failure without transferring a resource.
The generator checks the constructor's owner against its return type and rejects a C name collision before writing the header.

### Check a resource before reading it

Use `WIT_GETTER` for a resource method with no explicit parameters and a WIT `result` with two payload types.
For example, the [SQLite provider](../../vendor/sqlite/share/provider.c) reads the last insert row ID only while its connection is open and available.

```c
WIT_GETTER(sql_connection, last_insert_rowid, int64_t, sql_error, connected,
           sqlite3_last_insert_rowid(self->db))
```

The first two arguments name the generated resource and method.
The next two give the C types of the success and error payloads.
The guard receives `self` and the error pointer and fills the error on failure.
Only on success does the method evaluate the last expression once.
Use a full callback if reading the value can itself fail.

## Choose a host

The [command helper](share/wit-command.h) accepts a component path followed by the guest arguments.
It runs a `wasi:cli/run@0.2.x` export with standard I/O and the providers supplied by the application.
Use trusted components and providers.
Native code runs with the host process's permissions.
Choose the providers deliberately because a native library may allow access beyond the guest's WASI filesystem.

Use `wit_run(path, wasi, providers, count)` to configure a command yourself.
It takes ownership of a non-null WASI configuration and links the built-in WASI interfaces.
Pass `NULL` for `wasi` to link only your providers, as in the [isolated example](example/provider.c).
This lets the embedding application supply the environment interface without registering it twice.

To embed another world, create a `wit_host` for one guest, call `wit_host_add` for each generated interface before instantiation and invoke your own exports through Wasmtime.
Pass a context pointer to each registration and recover it with `wit_data`.
Keep that context and the interfaces alive until `wit_host_delete` runs after store and linker teardown.
Register all providers with the same host so their resource types stay distinct.

## Manage ownership

When upgrading the generator or native runtime, regenerate the headers from the same revision.
The internal writers for strings and bytes now take the current `wit_call` to report conversion errors.
Provider callback signatures stay the same.

- A `wit_string` borrows UTF-8 bytes with an explicit size.
  An embedded NUL is data.
  A `wit_bytes` borrows a byte list with the same lifetime.
  A list borrows an array of typed elements for the same call.
  Copy inputs that must survive the callback, including any nested slices.
  Use `wit_terminate` for a C string parameter and handle a null return for embedded NUL or allocation failure.
  The generated binding checks each returned string for UTF-8, including text after an embedded NUL.
  A nonempty string or byte list needs a non-null pointer.
  Invalid results trap before the component receives them.
  Call `wit_valid_text` inside a callback to report malformed native data as a typed WIT error instead.
- Keep returned strings, lists and their elements valid until the binding copies them after the callback returns.
  Borrow stable native data or use `wit_copy` to preserve a temporary string.
  Use `wit_alloc` for typed storage and `wit_alloc_bytes` for byte buffers.
  Packed byte inputs and output buffers have byte alignment even when the C parameter is `void *`.
  If a library requires stricter alignment, use a callback with `wit_alloc`.
  Both keep the storage alive through result conversion and record a trap if allocation fails.
  A zero-length request to `wit_alloc_bytes` reserves one writable byte.
  A pointer to a local array expires too soon.
- A resource input borrows the provider's native pointer for the call.
  Returning an owned resource transfers one non-null native pointer to the host.
  Implement the generated drop function to release it.
  Each owned element needs its own transfer, even in a list of copies of the same input.
  After `wit_fail`, return a well-formed value so the binding can still release any owners in its active fields.
  If one resource depends on another, retain the underlying native object until the last dependent releases it.
  The guest can drop the owner first.
- A returned WIT error is ordinary data.
  Use `wit_fail` for a trap when the declared result cannot describe the failure.
  Teardown releases any resources the guest did not drop.

## Alias a resource

An alias keeps the original resource's identity.
The [buffer interface](example/buffer.wit) declares `type image = snapshot`, returns an `image` from `copy` and accepts `borrow<image>` in `size`.
With the prefix `buf`, the generated header contains `typedef buf_snapshot buf_image;`.
The [provider](example/provider.c) implements one destructor, `buf_drop_snapshot`.
A value from `copy` can call a method of `snapshot` and a value from the constructor can go straight to `size`.

## Share a resource between providers

The [archive interface](example/buffer.wit) borrows a snapshot from the buffer provider and returns an independent copy.

```wit
interface archive {
  use buffer.{image as source};
  type saved = source;
  save: func(value: borrow<source>) -> saved;
}
```

Pass one `OWNER=PREFIX` argument for each interface that declares an imported resource.
Use the full versioned owner ID even if a different interface reexports the type.
The [build above](#generate-a-provider) passes `demo:buffer/buffer@1.0.0=buf`.
The generated `arc_source` and `arc_saved` both name `struct buf_snapshot`.

```c
static arc_saved *arc_save(wit_call *call, arc_source *value) {
  return buf_copy(call, (wit_bytes){value->data, value->size});
}
```

Register the owner before its consumers.
The host checks the provider object, interface ID and resource name at registration.
Each call still receives its own provider's `wit_data`.
Only the original provider defines the destructor.
Supply the same mapping to `binding/header` as a text map via `:providers` when generating headers from dX.
Listing functions with `--functions` needs no C prefixes.

## Share value types

Use `type` for a local name or `use` to import a value type from another interface.
Both generate a C `typedef` and reuse the target's conversions.
Supply the complete resolved WIT document so the generator can follow the imported type to its definition.

The [buffer interface](example/buffer.wit) uses `use metrics.{totals as stats}` to rename the imported record.
With the prefix `buf`, the generated declarations include the following types.

```c
typedef uint32_t buf_metrics_count;
typedef struct { buf_metrics_count f_created; buf_metrics_count f_dropped; } buf_metrics_totals;
typedef buf_metrics_totals buf_stats;
```

Imported types and their enum or variant constants include the declaring interface name.
A second alias for the same record uses the same struct.
The generator checks each imported name against the owner's type table and rejects ambiguous C names.
It generates only the types needed from other interfaces.
Generate each interface's functions separately if the guest calls them.

The [experimental WASI clocks timezone interface](https://github.com/WebAssembly/wasi-clocks/blob/v0.2.6/wit/timezone.wit) uses `datetime` from `wall-clock`.
Pass `--features clocks-timezone` to `wasm-tools component wit` when resolving this WIT package.

## Supported interfaces

The generator accepts synchronous functions, constructors, methods and static functions in one versioned interface.
Use lowercase ASCII names with digits and hyphens for WIT.
The C prefix consists of lowercase words separated by underscores, with digits allowed after the first letter of each word.
The first word cannot be `wit` or `wcb`.
The generator rejects collisions after converting hyphens to underscores.

| WIT | C |
| --- | --- |
| Boolean, integer or floating-point value | `bool`, a fixed-width integer, `float` or `double`. |
| `char` | `uint32_t` holding one [Unicode scalar value](https://component-model.bytecodealliance.org/design/wit.html#primitive-types). |
| `string` or `list<u8>` | `wit_string` or `wit_bytes`. |
| Enum | Prefixed C enum with a constant per case. |
| Flags | Named `uint32_t` mask with a constant per flag. |
| List | Struct with a typed `const` pointer named `data` and an element count named `size`. |
| Tuple | Struct with positional fields `f_0`, `f_1` and so on. |
| Record | Struct with an `f_` prefix on each field. |
| Variant | Struct with a `tag` and a union named `of` when payloads exist. |
| Borrowed resource input or owned resource output | Pointer to a provider-defined struct. |
| Option | Struct containing `present` and `value`. |
| Top-level result | Boolean status and output pointers for typed callbacks or an [explicit success code](#check-a-c-status-before-reading-outputs) for direct calls. |

The [buffer example](example/buffer.wit) passes the same C storage from `list<u32>` to `list<char>`.
The generated writer checks each character and traps on a surrogate or a value above U+10FFFF.
U+0000 is a valid character, including inside `option<char>`.

Lists, nonempty tuples, records and variants can contain scalars, strings, local enums, flags and other such aggregates.
A named list or tuple keeps its declared name.
Anonymous types take their name from their elements, as in `env_list_string`.
The generator emits each type after its dependencies and rejects conflicting names.
A named `list<u8>` is a typedef of `wit_bytes`.

Options can wrap any of these values and can appear in parameters, results and aggregates.
A named option also keeps its declared name, as in the [buffer example](example/buffer.wit) where `list<label>` contains values of `type label = option<string>`.
An omitted label can appear next to an empty string in the same list.
Options of scalars, strings and byte slices use the shared C types, so `env_option_string` is a typedef of `wit_option_string`.

Resources can appear inside lists, options, tuples, records and variant payloads.
For example, `copy-many: func(items: list<borrow<image>>) -> list<image>` takes a `buf_list_borrow_image` and returns a `buf_list_own_image`.
Both contain a `buf_image *const *data` and an element count.
Only the input borrows pointers.
The [WASI stream example](../../../tools/README.md#supply-wasi-streams-from-c) transfers an error resource in one case of a variant.

The generator rejects owned inputs, borrowed results and types that mix both directions.
Asynchronous calls are unsupported.
Use matching WIT sources on both sides.
Changes to a native library's C signatures, memory ownership or error conventions still require a review of the provider.

## Call the generator from dX

[Pin the package](../../../README.md#try-a-package) at `incubator/tooling/wit-c` and import `binding` or `clang` through your dependency prefix.
On a development checkout of dX, the Git pin supplies the generator and the five C runtime files under [`share/`](share).
If the dependency nickname is `bindings`, [unpack both](https://github.com/dialect-x/dx/blob/main/docs/spec/dependencies.md#unpacking-one-dependency) into a new directory after accepting the lock.

```sh
dx fetch --locked --unpack bindings tool
ls tool/main.dx tool/share
```

Use `dx run tool/main.dx` for the generator, `-Itool/share` for the headers and `tool/share/wit.c` with `tool/share/wit-command.c` for the host.
With dX v0.30.0 or earlier, use a checkout at the same revision for the C sources.

```dx
(import binding)
(import std/json)
(import std/result)

(test "an absent WIT package fails before producing a header"
  (match (json/read "{\"packages\":[],\"interfaces\":[]}")
    ((Ok document) (result/is-err (binding/header document "demo:buffer/buffer@1.0.0" "buf")))
    (_ false)))
```
