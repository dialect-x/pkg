# Native C providers for WIT

Use one [WIT interface](https://component-model.bytecodealliance.org/design/wit.html) for a dX component and the C library that implements its imports.
dX generates the guest adapters and this package generates the host callbacks for the [Wasmtime component linker](https://docs.wasmtime.dev/c-api/component_2linker_8h.html).
The C implementation deals with named operations, typed values and ordinary pointers.
The [runtime](native/wit.h) keeps those pointers on the host and runs the resource destructors.

## Run the example

Use dX v0.23.0, wasm-tools 1.264.0, a C11 compiler and the Wasmtime 48 C API with component and WASI support.
Run these commands from the collection root.

```sh
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
dx test incubator/tooling/wit-c
bash incubator/tooling/wit-c/tools/test-host.sh
```

The [example](example/buffer.wit) lets a [dX command](example/app.dx.in) read a native snapshot after changing its original byte array.
The [provider](example/provider.c) copies the input once and frees it when the guest drops the resource.
The script checks 26 drops on success and another drop during teardown after a trap.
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
wasm-tools component wit "$root/example/buffer.wit" --json |
  dx run "$root/main.dx" demo:buffer/buffer@1.0.0 buf > "$work/buffer.h"
wasm-tools component wit "$root/example/cli.wit" --json |
  dx run "$root/main.dx" wasi:cli/environment@0.2.6 env > "$work/environment.h"
cc -std=c11 -O2 -isystem "$WASMTIME_C_API/include" -I"$root/native" -I"$work" \
  "$root/example/provider.c" "$root/example/environment.c" \
  "$root/native/wit.c" "$root/native/wit-command.c" \
  -L"$WASMTIME_C_API/lib" -Wl,-rpath,"$WASMTIME_C_API/lib" -lwasmtime -o "$work/host"
```

Include each generated header in one C file and implement its static declarations there.
For example, the WIT method `snapshot.at` becomes the following declaration.

```c
static wit_option_u8 buf_snapshot_at(wit_call *c, buf_snapshot *arg_self, uint32_t arg_index);
```

Return `(wit_option_u8){true, byte}` for a present byte or `(wit_option_u8){0}` for absence.
For a WIT `result`, return true for success or false for failure and fill the corresponding output pointer.
An empty arm omits its pointer.
The compiler checks the C implementation against the header.

The [environment interface](example/cli.wit) has three functions.
The generator translates their WIT return types into these C declarations.

```c
static env_list_tuple_string_string env_get_environment(wit_call *c);
static env_list_string env_get_arguments(wit_call *c);
static wit_option_string env_initial_cwd(wit_call *c);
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

## Choose a host

The [command helper](native/wit-command.h) accepts a component path followed by the guest arguments.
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

- A `wit_string` borrows UTF-8 bytes with an explicit size.
  An embedded NUL is data.
  A `wit_bytes` borrows a byte list with the same lifetime.
  A list borrows an array of typed elements for the same call.
  Copy inputs that must survive the callback, including any nested slices.
- Keep returned strings, lists and their elements valid until the binding copies them after the callback returns.
  Borrow stable native data, use `wit_copy` for a temporary string or allocate call storage with `wit_alloc`.
  A pointer to a local array expires too soon.
- A resource input borrows the provider's native pointer for the call.
  Returning an owned resource transfers one non-null native pointer to the host.
  Implement the generated drop function to release it.
  If one resource depends on another, retain the underlying native object until the last dependent releases it.
  The guest can drop the owner first.
- A returned WIT error is ordinary data.
  Use `wit_fail` for a trap when the declared result cannot describe the failure.
  Teardown releases any resources the guest did not drop.

## Supported interfaces

The generator accepts synchronous functions, constructors, methods and static functions in one versioned interface.
Use lowercase ASCII names with digits and hyphens and a single lowercase word for the prefix.
The prefixes `wit` and `wcb` are reserved.
The generator rejects collisions after converting hyphens to underscores.

| WIT | C |
| --- | --- |
| Boolean, integer or floating-point value | `bool`, a fixed-width integer, `float` or `double`. |
| `string` or `list<u8>` | `wit_string` or `wit_bytes`. |
| Enum | Prefixed C enum with a constant per case. |
| List | Struct with a typed `const` pointer named `data` and an element count named `size`. |
| Tuple | Struct with positional fields `f_0`, `f_1` and so on. |
| Record | Struct with an `f_` prefix on each field. |
| Variant | Struct with a `tag` and a union named `of` when payloads exist. |
| Borrowed resource input or owned resource output | Pointer to a provider-defined struct. |
| Optional scalar, string or byte output | Struct containing `present` and `value`. |
| Top-level result | Boolean status and output pointers for the nonempty arms. |

Lists, nonempty tuples, records and variants can contain scalars, strings, local enums and other such aggregates.
A named list or tuple keeps its declared name.
Anonymous types take their name from their elements, as in `env_list_string`.
The generator emits each type after its dependencies and rejects conflicting names.
A named `list<u8>` is a typedef of `wit_bytes`.

Imported type aliases, asynchronous calls, optional inputs and resources inside aggregates need a different binding or an extension to the generator.
Use matching WIT sources on both sides.
Changes to a native library's C signatures, memory ownership or error conventions still require a review of the provider.

## Call the generator from dX

[Pin the package](../../../README.md#try-a-package) at `incubator/tooling/wit-c` and import `binding` through your dependency prefix.
The Git pin supplies the dX library.
Take the C runtime from the same collection revision when compiling a provider.

```dx
(import binding)
(import std/json)
(import std/result)

(test "an absent WIT package fails before producing a header"
  (match (json/read "{\"packages\":[],\"interfaces\":[]}")
    ((Ok document) (result/is-err (binding/header document "demo:buffer/buffer@1.0.0" "buf")))
    (_ false)))
```
