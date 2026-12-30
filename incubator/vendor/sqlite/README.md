# SQLite for WASI components

Import [`dx:sqlite/database@0.1.0`](wit/sqlite.wit) to open databases, prepare statements, stream rows, work with incremental blobs and copy databases.
The [key-value command](example/app.dx.in) uses named parameters to save text and reopens the file read-only to look up a key.
Each guest can own multiple connections, statements, blob handles and backups.

The interface uses the [WebAssembly Component Model](https://component-model.bytecodealliance.org/design/wit.html).
This package defines the SQLite contract.
The [WIT C generator](../../tooling/wit-c) and dX derive both sides of the interface from it.
The [native provider](share/provider.c) calls the [SQLite C API](https://www.sqlite.org/c3ref/intro.html) and manages its pointers.
The [host builder](../../tooling/wasi-host/share/build-host.sh) binds library diagnostics and [memory statistics](#inspect-sqlite-memory-use) directly to SQLite.
When upgrading a custom host, regenerate `sqlite.h` with the [symbol, integer and output mappings](../../tooling/wit-c/README.md#call-existing-c-functions-directly) and include `sqlite3.h` first.
For a core Wasm application with an existing host connection, see [the embedded adapter](embedded.md).

## Run a file-backed command

Use [the collection toolchain](../../../README.md#find-a-package), wasm-tools 1.264.0, a C11 compiler, SQLite 3.37 or later with development headers and the Wasmtime 48 C API with WASI and component support.
From the collection root, run the following in a shell with Bash.
The host opens files with your process permissions, including files accessed through SQL.
Run only trusted components and SQL.

```sh
set -eu
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
work=$(mktemp -d)
work=$(cd "$work" && pwd -P)
export DX_CACHE_DIR="$work/cache"
bash tools/build-host.sh -o "$work/host" sqlite
bash tools/build-example.sh sqlite "$work/guest"
cd "$work"
./host guest/app.wasm notes.db title "Ada's notebook"
./host guest/app.wasm notes.db title
```

Both commands print `Ada's notebook`.
Run `sqlite3 notes.db 'SELECT k,v FROM kv'` to read the same row with the native SQLite shell.
The temporary directory contains the database, generated adapters, component and host.
The [example builder](../../../tools/build-example.sh) stages the project and runs the generation and build commands below.

## Use the contract in your project

Start with the [world](example/app.wit) and [target](example/lib.dx.in).
Replace the local `(depend store (path "sqlite"))` with a [pinned dependency](../../../README.md#try-a-package) on `incubator/vendor/sqlite` and run `dx fetch`.
Keep `(depend store)` in the target's world so dX loads the WIT package from that pin.
Keep the example’s local stream dependency or pin `stable/io/stream` at the same revision.
The [stream library](../../../stable/io/stream) divides each line into writes of at most 4,096 bytes, including the final newline.
The command imports a [subset of WASI CLI](../../tooling/wasi-host/cli/cli.wit) and [WASI I/O](../../tooling/wasi-host/io/io.wit) for arguments and output.
Use the same collection revision to [build the native host](../../tooling/wasi-host/share/build-host.sh).

Run `dx deps --wit --target app --write-adapters app` to generate `incoming.dx`, `wit-type.dx` and `entry.dx` for your world.
Call the generated methods directly from `app.dx`.
For example, the following function binds a key and copies the first result before releasing the statement.

```lisp
(import incoming :as db)
(import wit-type :as t)
(import std/option)
(import std/result)
(import std/text)

(fn first [(s t/resource--statement) (key text/T)] (result/T (option/T t/variant--value) t/record--error)
  (do
    (try/result (db/database--statement--bind-named s ":key" (variant _ case-text key)))
    (match (try/result (db/database--statement--step s))
      ((case-done) (variant _ Ok (variant _ None)))
      ((case-row) (variant _ Ok (variant _ Some (try/result (db/database--statement--column s 0))))))))

; Looks up one key on a caller-owned connection.
(fn lookup [(c t/resource--connection) (key text/T)] (result/T (option/T t/variant--value) t/record--error)
  (let/* [
    (s (try/result (db/database--connection--prepare c "SELECT v FROM kv WHERE k=:key")))
    (answer (first s key))]
    (do (t/drop--statement s) answer)))
```

Use `dx deps --wit --target app --check-adapters app` to check that generated files match the current world.
Inspect the final component with `wasm-tools component wit guest/app.wasm` to see which methods it needs.
The native host runs the `wasi:cli/run` export and supplies the SQLite imports.
Plain `dx run` does not supply this provider.

## Inspect a table declaration

Use [`sqlite3_table_column_metadata`](https://www.sqlite.org/c3ref/table_column_metadata.html) through `connection.table-column-metadata` to inspect a column by name.
The result gives its optional declared type, default collation and the `not-null`, `primary-key` and `auto-increment` flags.
For a rowid alias, SQLite reports the corresponding integer primary key.
Use `statement.column-decltype` for a prepared result column.

```dx
(import incoming :as db)
(import wit-type :as t)
(import std/option)
(import std/result)
(import std/text)

; Reads the declared type of the value column in the example database.
(fn value-type [(c t/resource--connection)] (result/T (option/T text/T) t/record--error)
  (let column (try/result (db/database--connection--table-column-metadata c (variant _ Some "main") "kv" "v"))
    (variant _ Ok (get column declared-type))))
```

Pass `(variant _ None)` for the schema to use SQLite’s normal lookup order, which can select a temporary table before one in `main`.
Use `(db/database--connection--check-table c (variant _ None) "kv")` for a table check without selecting a column.
Both calls preserve SQLite errors for missing tables and views.
A missing column returns an error while an existing column with no declared type returns `None` in `declared-type`.

## Prepare a script

Use `connection.prepare` for exactly one statement and `connection.exec` for a script whose rows you can discard.
When you need to bind parameters or inspect results in a script, `connection.prepare-next` calls [`sqlite3_prepare_v3`](https://www.sqlite.org/c3ref/prepare.html).
SQLite identifies the first statement, including any semicolons in strings, comments or trigger bodies.
The call returns `None` for empty input or comments alone.
Otherwise it returns an owned `statement` and a `tail` containing the exact uncompiled suffix, including leading whitespace.
A syntax error in a later statement appears when you prepare that suffix.

The visitor below can bind values and step the statement until completion.
The caller finalizes and drops the statement even if the visitor returns an error.

```lisp
(import incoming :as db)
(import wit-type :as t)
(import std/result)

; Lends each statement to the visitor and closes it before compiling the next one.
(fn visit-script [(c t/resource--connection) (sql text/T)
  (visit (-> t/resource--statement (result/T unit/T t/record--error)))] (result/T unit/T t/record--error)
  (match (try/result (db/database--connection--prepare-next c sql (t/empty--prepare-flags)))
    ((None) (variant _ Ok ()))
    ((Some {statement s tail rest})
      (let/* [
        (answer (visit s))
        (closed (db/database--statement--finalize s))]
        (do
          (t/drop--statement s)
          (try/result answer)
          (try/result closed)
          (visit-script c rest visit))))))
```

Use [prepare flags](https://www.sqlite.org/c3ref/c_prepare_dont_log.html) to hint at repeated use with `flag-persistent` or reject virtual tables with `flag-no-vtab`.
For example, pass `(t/singleton--prepare-flags (variant _ flag-persistent))` for a statement you plan to reset and reuse.
The provider rejects embedded NUL anywhere in the SQL.
Each call copies the remaining string across the component boundary.
Use `exec` for large scripts when you do not need individual statements.

## Read a complete row

Use `step` and `column` for a single value or a subset of columns.
For a scan that uses every column, `next-row` performs one [SQLite step](https://www.sqlite.org/c3ref/step.html) and copies the current values in one host call.
The result is a `case-row` containing an array in column order or `case-done` when the statement finishes.
A [zero-column row](https://www.sqlite.org/c3ref/data_count.html) from `PRAGMA incremental_vacuum` still counts as a row.

```lisp
(import incoming :as db)
(import wit-type :as t)
(import std/array)
(import std/result)

; Visits every remaining row of a prepared statement.
(fn scan [(s t/resource--statement) (visit (-> (array/T t/variant--value) unit/T))]
  (result/T unit/T t/record--error)
  (match (try/result (db/database--statement--next-row s))
    ((case-done) (variant _ Ok ()))
    ((case-row values) (do (visit values) (scan s visit)))))
```

The caller owns the statement and can retain the returned arrays after advancing or finalizing it.
Both `next-row` and `step` advance the cursor.
Use `column` to inspect the current row again.
If conversion fails, for example on malformed UTF-8, the statement stays on that row.
Stop at `case-done` and reset explicitly before rerunning a statement.
Build the host and regenerate the guest adapters from a revision that provides `next-row`.

## Read rows in batches

For scans of many small rows, `next-rows(limit)` groups several [SQLite steps](https://www.sqlite.org/c3ref/step.html) into one host call.
This is a convenience method in the package.
Use `next-row` when processing each row immediately or reading large blobs.

The result has `rows`, `columns`, a flat array of typed `cells` and a `done` flag.
Cell indices start at zero and follow the formula `row * columns + column`.
Use `rows` to count rows even when there are no columns.
Process the returned rows before checking `done`, which records whether the provider saw `SQLITE_DONE`.

```lisp
(import incoming :as db)
(import wit-type :as t)
(import std/result)

; Visits each nonempty batch of a prepared statement.
(fn scan-batches [(s t/resource--statement) (visit (-> t/record--row-batch unit/T))]
  (result/T unit/T t/record--error)
  (let batch (try/result (db/database--statement--next-rows s 16))
    (do
      (if (> (get batch rows) 0) (visit batch) ())
      (if (get batch done) (variant _ Ok ()) (scan-batches s visit)))))
```

The limit is an upper bound.
Zero returns `SQLITE_RANGE` without advancing the statement.
The provider stops before exceeding 1,024 cells or after reading at least 4,096 bytes of text and blobs in a batch.
It always returns a whole row even if that row exceeds either bound.
The provider copies [SQLite’s borrowed values](https://www.sqlite.org/c3ref/column_blob.html) before advancing.

A short batch can still have `done` set to false.
In that case the statement stays on the last returned row and `column` can read it again.
After `done`, reset explicitly to run the statement again.
If a step or conversion fails, the call returns the error without a partial batch.
Earlier steps in the same call have already run and the provider does not roll them back.

## Copy a database

SQLite’s [online backup API](https://www.sqlite.org/c3ref/backup_finish.html) copies one schema between two connections.
For example, open a file as the destination and use an in-memory database as the source.
A completed copy **replaces** the destination schema.
Reverse the connections to restore from the file.

```lisp
(import incoming :as db)
(import wit-type :as t)
(import std/result)

; Copies the source database into the caller's destination.
(fn copy-main [(dst t/resource--connection) (src t/resource--connection)] (result/T unit/T t/record--error)
  (let/* [
    (b (try/result (db/database--connection--backup-init dst "main" src "main")))
    (copied (db/database--backup--step b -1))
    (finished (db/database--backup--finish b))]
    (do
      (t/drop--backup b)
      (match copied ((Err e) (raise e)) ((Ok _) finished)))))
```

For an incremental copy, pass a positive page count to `step`.
Continue after `case-more` and stop at `case-done`.
Read `page-count` and `remaining` after each step to track progress.
If the source changes between steps, SQLite may restart the copy.
A negative count copies all remaining pages in one step.

Use an idle destination with no active transaction, statement, blob or backup.
The provider reserves that connection until `finish` or drop, even after `case-done`.
Other calls on the destination return `SQLITE_BUSY`.
Keep shared cache disabled so another connection cannot access the same destination cache.
You can still use the source between steps.
On `SQLITE_BUSY` or `SQLITE_LOCKED`, retry the step after resolving the contention or finish to cancel.
Finishing or dropping an incomplete backup rolls back its writes.

## Inspect SQLite memory use

[SQLite memory statistics](https://www.sqlite.org/c3ref/memory_highwater.html) cover the entire SQLite library in the host process.
They include all connections.
Use `(db/database--memory-used)` for the current allocation in bytes and `(db/database--memory-highwater 0)` for its peak.
A nonzero argument returns the previous peak and resets it to the current usage.

For other counters, pass a [status code](https://www.sqlite.org/c3ref/c_status_malloc_count.html) and a reset flag to [`status64`](https://www.sqlite.org/c3ref/status.html).
The tuple contains the result code, current value and high-water mark.
Check the code before reading either count.
Some operations define only one count and a nonzero flag resets the peak only where supported.
Use zero when other clients share the library and need its history.

```dx
(import incoming :as db)
(import std/result)

; Reads the peak allocated bytes with SQLITE_STATUS_MEMORY_USED.
(fn peak-bytes [] (result/T i64/T i32/T)
  (let/* [
    (stats (db/database--status64 0 0))
    (code (get stats item-0))]
    (if (= code 0) (variant _ Ok (get stats item-2)) (variant _ Err code))))
```

## Map SQLite calls to WIT

| SQLite operations | Guest contract |
| --- | --- |
| [Open](https://www.sqlite.org/c3ref/open.html) and [close](https://www.sqlite.org/c3ref/close.html) | `open(path, access)` selects read-only, read-write or read-write with creation. Check `connection.read-only` for the actual access. |
| [Prepare](https://www.sqlite.org/c3ref/prepare.html) and [exec](https://www.sqlite.org/c3ref/exec.html) | `prepare` takes one statement with optional trailing whitespace. [`prepare-next`](#prepare-a-script) returns a statement and the uncompiled suffix. Use `exec` for a script without result rows. |
| [Table and column metadata](#inspect-a-table-declaration) | `check-table` verifies a table by name and `table-column-metadata` reads one column declaration. |
| [Bind](https://www.sqlite.org/c3ref/bind_blob.html) and inspect parameters | Slots start at one. Named parameters include their prefix. `parameter-count` includes holes before a numbered slot. |
| [Step](https://www.sqlite.org/c3ref/step.html) and [read columns](https://www.sqlite.org/c3ref/column_blob.html) | Read zero-based columns only after `row`. The value cases preserve signed 64-bit integers, doubles, text, bytes and NULL. The guest owns its copies after the next step. Use [batches](#read-rows-in-batches) to read several complete rows per call. |
| [Reset](https://www.sqlite.org/c3ref/reset.html), [clear](https://www.sqlite.org/c3ref/clear_bindings.html) and [finalize](https://www.sqlite.org/c3ref/finalize.html) | Reset preserves bindings and can report the preceding execution error. Clear sets parameters to NULL. Finalize releases the statement even on error. |
| [Incremental blobs](https://www.sqlite.org/c3ref/blob_open.html) | Use `bind-zeroblob` to reserve space. Open a row by schema, table, column and rowid. Read and write bounded chunks, reopen on another row or close to observe commit errors. |
| [Transaction state](https://www.sqlite.org/c3ref/txn_state.html) and [WAL checkpoints](https://www.sqlite.org/c3ref/wal_checkpoint_v2.html) | Inspect autocommit, transaction state, changes and rowids. Configure lock waiting with `busy-timeout` and select a checkpoint mode per schema. |
| [Online backup](#copy-a-database) | `connection.backup-init` takes the destination schema, source connection and source schema in SQLite order. The owned `backup` provides `step`, `remaining`, `page-count` and `finish`. |
| [Limits](https://www.sqlite.org/c3ref/limit.html) and [statement counters](https://www.sqlite.org/c3ref/stmt_status.html) | Pass a negative value to inspect a limit. Read counters such as VM steps or sorts with an optional reset. |

Drop every owned resource through `wit-type`, even after an explicit `close`, `finalize` or `finish`.
Explicit calls report errors that a destructor cannot return.
An explicit connection close reports `SQLITE_BUSY` while a statement, blob or backup still uses it.
Dropping the connection first lets those handles continue until the last one releases it.
The host releases remaining resources during teardown after a trap.

Errors carry a numeric primary code, an extended code and a diagnostic captured at the failing call.
Use the codes for decisions.
Paths, SQL and identifiers reject embedded NULs.
Bound text preserves embedded NULs and blobs preserve arbitrary bytes.
Reading malformed text returns `SQLITE_MISMATCH`.
Use `CAST(value AS BLOB)` to retrieve the underlying bytes.
Expanded SQL can reveal bound values.

The interface covers synchronous operations with copied data.
SQLite callbacks, custom functions, virtual tables and extension loading have no dedicated bindings.

## Verify the provider

Run these commands from the collection root.
The [integration check](tools/check.dx.in) exercises every operation, including conflicting writers, failed reset, a WAL checkpoint and rollback of an open transaction or partial backup on a trap.

```sh
bash incubator/vendor/sqlite/tools/test-provider.sh
bash incubator/vendor/sqlite/tools/test-provider.sh --sanitize
```

The second command requires AddressSanitizer and UndefinedBehaviorSanitizer.
