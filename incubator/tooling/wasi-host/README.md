# Build a WASI guest and native host from one pin

The [guest](app.dx) creates a SQLite table, inserts the value 42 and closes the connection.
It checks the database header through a read-only mapping after releasing the file handle.
The [world](wit/app.wit) declares the guest's imports and WASI entry point.

The [package](lib.dx) depends on [SQLite](../../vendor/sqlite), [memory mapping](../../io/mapped-file) and the [C binding generator](../wit-c).
All four packages come from the same Git revision.
The generator reads the same two WIT contracts as dX.

## Pin the package

Use dX v0.31.0 or later for [`--unpack-tree`](https://github.com/dialect-x/dx/blob/v0.31.0/docs/spec/dependencies.md#unpacking-a-package-with-its-siblings).
For dX v0.30.0, use the [checkout example](../../../tools/README.md#run-both-providers).
The native build requires Bash, wasm-tools 1.264.0, a C11 compiler, SQLite development files for version 3.37 or later and the Wasmtime 48 C API with WASI and component support.

In an empty project, save this as `lib.dx` and replace `FULL_COMMIT_ID` with a reviewed [collection revision](https://github.com/dialect-x/pkg/commits/main/).

```lisp
(library "client"
  (depend kit
    (git "https://github.com/dialect-x/pkg.git" "FULL_COMMIT_ID" "incubator/tooling/wasi-host")))
```

```sh
dx fetch
dx fetch --locked --unpack-tree kit source
```

Keep `dx.lock` with your manifest.
The second command works offline and needs a new destination.
To build on another machine, first [transfer the locked snapshots](https://github.com/dialect-x/dx/blob/v0.31.0/docs/spec/dependencies.md#exporting-reviewed-snapshots).

## Build and run offline

Review the [build script](share/build-host.sh), [host](share/host.c) and provider sources before running them.
Native code runs with the permissions of your process.
Use trusted guests and pass a fresh database path.

```sh
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
cd source/incubator/tooling/wasi-host
dx deps --workspace ../../.. --wit --target app --write-adapters app
dx deps --workspace ../../.. --wit --target app --check-adapters app
dx build --workspace ../../.. --target app -o app.wasm
wasm-tools validate app.wasm
bash share/build-host.sh -o host sqlite mmap
./host app.wasm fresh.db
```

A successful run exits silently with status zero.
Running it again with the same database fails because the table already exists.
You can edit `app.dx` and repeat the build with a new database name.
Regenerate the adapters after changing the WIT contracts.

Run `bash incubator/tooling/wasi-host/tools/test-package.sh` in a collection checkout to [test the transfer](tools/test-package.sh) under a different channel with Git and Node blocked during the offline steps.
Pass `--sanitize` to check the native host with AddressSanitizer and UndefinedBehaviorSanitizer.
