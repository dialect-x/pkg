# Native providers for WASI commands

Choose a [SQLite](../incubator/vendor/sqlite) database, [memory mapping](../incubator/io/mapped-file) or both when building a native command host.
The host registers only the requested WIT interfaces alongside WASI.
Native providers run with the process's permissions.
Use trusted components and inputs.

Use [the collection toolchain](../README.md#find-a-package), wasm-tools 1.264.0, a C11 compiler and the Wasmtime 48 C API with component and WASI support.
For SQLite, install development headers and a library at version 3.37 or later.
The examples run on Apple Silicon macOS, Linux ARM64 and Linux amd64.

## Run both providers

Run the following commands from the collection root.

```sh
set -eu
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
work=$(mktemp -d)
bash tools/build-host.sh -o "$work/host" sqlite mmap
bash tools/build-example.sh both "$work/guest"
"$work/host" "$work/guest/app.wasm" "$work/test.db"
```

The [dX guest](../incubator/tooling/wasi-host/app.dx) creates a SQLite table, closes the writer and maps the first 16 bytes read-only to verify the SQLite header.
Pass a fresh database path on each run.
Use `sqlite` or `mmap` with both scripts for a single provider and its own example.

The [example builder](build-example.sh) creates an editable project and runs dX to generate guest adapters from the [world](../incubator/tooling/wasi-host/wit/app.wit).
After editing `app.dx`, run `dx build --target app -o app.wasm` in the guest directory.
The [host builder](../incubator/tooling/wasi-host/share/build-host.sh) generates the C callback declarations and Wasmtime bindings with [wit-c](../incubator/tooling/wit-c).
The provider implementations handle pointers, native errors and lifetimes.
For a custom host, register the generated interfaces as in [host.c](../incubator/tooling/wasi-host/share/host.c).

To work offline without a checkout, [pin the guest and its native dependencies](../incubator/tooling/wasi-host) and unpack them together.

## Check the interface from C

[wit-bindgen](https://github.com/bytecodealliance/wit-bindgen) can generate an independent C guest from the same world.
The [C example](example/guest.c) writes bytes into anonymous memory and reads them back through a bound SQLite parameter.
It checks the SQL returned by [`prepare-next`](../incubator/vendor/sqlite/README.md#prepare-a-script) and frees that string independently of the statement.
It then resets the statement and checks the blob and integer cells from [two rows in one call](../incubator/vendor/sqlite/README.md#read-rows-in-batches).
It drops the region before using the copied bytes and drops the connection before executing the statement.

```sh
bash tools/test-providers.sh
bash tools/test-c-guest.sh
```

The first check also verifies the diagnostic when either provider is missing.
The second requires `wit-bindgen` and Zig with WASI support.
It was tested with wit-bindgen 0.64.1 and Zig 0.17.1.
The [script](test-c-guest.sh) runs `wit-bindgen c`, builds a core Wasm reactor and uses `wasm-tools component new` to produce the command.
The same native host accepts both guests.
Pass `--sanitize` to either test to check the host with AddressSanitizer and UndefinedBehaviorSanitizer.

## Supply WASI streams from C

The [capture example](example/capture.c) runs the same mapped-file command with arguments, stdout and stderr supplied by C.
The [test](test-streams.sh) generates five WASI headers from the imports retained in the compiled command.
The CLI interfaces return streams owned by `wasi:io/streams`.
A failed write can return a `wasi:io/error` resource inside the `last-operation-failed` case of `stream-error`.
Register each declaring interface before the providers using it.

```sh
bash tools/test-streams.sh
bash tools/test-streams.sh --sanitize
```

The test checks the byte count on stdout, a usage message on stderr, a closed stream and a failed write.
It verifies each resource is released once and treats a runtime trap as a test failure.
The example implements only the operations the command imports.

## Use the same C function on the host and in Wasm

The [Layout contract for hit testing](../stable/graphics/layout/wit/world-provider.wit) takes six signed coordinates and dimensions.
The [client](example/point.dx.in) checks all 262,144 combinations of eight boundary values against an independent calculation.
The [test script](test-direct.sh) builds this command once and runs it with each implementation.
It uses [the dX component linker](https://github.com/dialect-x/dx/blob/main/docs/spec/components.md#linking-component-files) to check each provider component against Layout's WIT and link the compiled client with `dx compose`.

```sh
bash tools/test-direct.sh
bash tools/test-direct.sh --component
```

The first command runs the [dX implementation](../stable/graphics/layout/wasm.dx) and the [native C implementation](example/geometry.c).
[`wit-c --direct`](../incubator/tooling/wit-c/README.md#call-existing-c-functions-directly) generates the Wasmtime callbacks and checks the C prototype.
Changing one coordinate to an unsigned value must prevent compilation.

The second command also generates a C header and component adapter with `wit-bindgen c`.
It builds the same C function with Zig for WASI, compares the exported WIT with the dX component and repeats the client checks.
Use the same versions of wit-bindgen and Zig as for the [C guest](#check-the-interface-from-c).

For the other Layout world, use the [track allocator](../stable/graphics/layout/README.md#allocate-tracks-through-wasm) with its dX and Rust providers.
