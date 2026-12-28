# SQLite prepared statements

Use `database/run` to execute one statement on a connection your application opens.
The dX code binds values by slot and returns the column names and rows.
The [native adapter](native/dx-sqlite.h) links SQLite to a Wasmtime guest.
Use it with trusted programs and SQL.
The guest has the SQL capabilities of the supplied connection, including any file access SQLite permits.

## Try the package

With dX v0.19.0, a C11 compiler, the SQLite development files and the Wasmtime C API, run these commands from the collection root.
The [integration checks](host-check.dx) use SQLite 3.35 or later for [RETURNING](https://www.sqlite.org/lang_returning.html).
They run against an in-memory database.

```sh
dx test incubator/vendor/sqlite
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
bash incubator/vendor/sqlite/tools/test-host.sh
```

For your own program, [pin the package](../../../README.md#try-a-package) at `incubator/vendor/sqlite` and use `store` as the dependency name.
Save this example as `check.dx` next to your project declaration.

```lisp
(import store/database :as db)
(import std/option)

; Checks a bound value on the host connection.
(fn check [] bool/T
  (match (db/run "SELECT ? AS name" (array/literal db/Value (variant _ Text "Zoë")))
    ((Ok table)
      (match (db/field table 0 "name")
        ((Some (Text "Zoë")) true)
        (_ false)))
    (_ false)))
```

Run `dx build --module check.dx -o check.wasm`.
The standard `dx run` host does not supply the `dx_sqlite_v1` import.
The [test runner](tools/check-host.c) shows how to call the exported `check` function with the adapter.

## Bind and read values

Pass an array of `database/Value` as the second argument or omit it for statements without parameters.
A value is an `Integer` with a signed 64-bit payload, a `Real` with a binary64 payload, a `Text`, a `Blob` or a `Null`.
Use a blob for arbitrary bytes.
The binding supplies explicit byte counts and preserves empty text and empty blobs separately from SQL NULL.

- Index zero in the array fills SQLite slot one.
  Supply every slot through the [largest parameter index](https://www.sqlite.org/c3ref/bind_parameter_count.html).
  A repeated name reuses its slot and `?3` needs three values even if earlier slots go unused.
- Use one statement with optional trailing whitespace.
  The adapter rejects a NUL in SQL and any non-whitespace left after the statement, including a comment following a semicolon.
- A successful command returns a table with zero columns and rows when it produces no results.
  A query returning no rows still reports its column names.
  All rows are materialized, so use SQL limits to bound large results.
- `database/field` looks up the first exact column name in a zero-based row.
  Read `columns` and `rows` directly to retain duplicate names.

```dx
(import database :as db)
(import std/option)

(test "SQL NULL is present and a missing column is absent"
  (let table (new db/Table (array/literal _ "city")
    (array/literal _ (array/literal db/Value (variant _ Null))))
    (and
      (match (db/field table 0 "city") ((Some (Null)) true) (_ false))
      (match (db/field table 0 "country") ((None) true) (_ false)))))
```

## Handle errors

`ParameterCount` gives the required count and the supplied count.
`InvalidText` covers malformed UTF-16 input and invalid UTF-8 returned as text.
`Sqlite` carries the SQLite result code and a diagnostic message.
Use the code for program decisions.

An error can follow a write.
For example, SQLite can insert a row before dX rejects invalid text in its `RETURNING` output.
Wrap related calls in an explicit [transaction](https://www.sqlite.org/lang_transaction.html) and roll back on failure when your application needs that guarantee.

## Embed the adapter

Get [the C source](native/dx-sqlite.c) and header from the same revision as the dX dependency.
Compile them into your host and link SQLite and Wasmtime as in [the test script](tools/test-host.sh).
The package uses one connection and one active statement per guest.
Keep that connection and the adapter state alive until all calls finish.

1. Initialize `dx_sqlite db = {.connection = connection};` with an open `sqlite3 *`.
2. Call `dx_sqlite_link(linker, &db)` before instantiating the module and handle any returned Wasmtime error.
3. Run the guest serially.
   Each call to `database/run` finalizes its statement before returning.
4. After a trap, call `dx_sqlite_finish(&db)` before reusing the connection.
   The host remains responsible for closing the connection.
