# SQLite prepared statements

Use `database/run` to get a table or [`database/visit`](#visit-rows-as-they-arrive) to handle one row at a time.
Both bind values by slot and execute one statement on a connection your application opens.
The [native adapter](native/dx-sqlite.h) links SQLite to a Wasmtime guest.
Use it with trusted programs and SQL.
The guest has the SQL capabilities of the supplied connection, including any file access SQLite permits.

## Try the package

With dX v0.20.0, a C11 compiler, the SQLite development files and the Wasmtime C API, run these commands from the collection root.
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

Pass an array of `database/Value` as the last argument or omit it for statements without parameters.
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
  `database/run` keeps every row, so use SQL limits to bound large tables.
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

## Visit rows as they arrive

Use `database/visit` when you can process rows one at a time.
Pass the SQL, a callback and optionally the parameter array.
Return `true` from the callback to continue or `false` to stop before the next [step](https://www.sqlite.org/c3ref/step.html).
On success you get the column names, even for an empty result.
A command without result columns returns an empty array.

This alternative `check.dx` keeps the first non-null label and stops before the last row.

```lisp
(import store/database :as db)
(import std/option)

(struct/private Choice [(mut label (option/T text/T))])

; Stops when a text label is available.
(fn check [] bool/T
  (let/* [
    (choice (new Choice (variant _ None)))
    (sql "SELECT NULL AS label UNION ALL SELECT ? UNION ALL SELECT 'later'")
    (answer (db/visit sql (lambda [_ row]
      (match row
        ((:array (Text s)) (do (set choice label (variant _ Some s)) false))
        (_ true)))
      (array/literal db/Value (variant _ Text "first"))))]
    (match answer
      ((Ok (:array "label")) (match (get choice label) ((Some "first") true) (_ false)))
      (_ false))))
```

The callback receives the same column names on every call and a fresh row whose values it may keep.
Treat the names as read-only.
A nested statement on this connection returns `Busy`.
Rows already delivered stay visible if a later row fails.

The wrapper keeps no list of visited rows.
SQLite itself may buffer results, including [all output from RETURNING](https://www.sqlite.org/lang_returning.html#processing_order).
Stopping early can still commit the entire write.
Check the result even after stopping because [finalizing the statement](https://www.sqlite.org/c3ref/finalize.html) can fail.
An earlier error takes precedence.

## Handle errors

`ParameterCount` gives the required count and the supplied count.
`InvalidText` covers malformed UTF-16 input and invalid UTF-8 returned as text.
`Sqlite` carries the SQLite result code and a diagnostic message.
Use the code for program decisions.

An error can follow a write.
For example, SQLite can insert a row before dX rejects invalid text in its `RETURNING` output.
Group related calls in a [transaction](#group-related-statements) when they must succeed together.

## Group related statements

Call `database/transaction` with a function that returns a result.
The callback runs once after SQLite accepts a [savepoint](https://www.sqlite.org/lang_savepoint.html).
Returning `Ok` releases it.
Releasing the outermost savepoint commits the transaction.
An enclosing caller can still roll back a successful nested call.

```lisp
(import store/database :as db)
(import std/option)
(import std/result)

(fn/private add [] (result/T db/Table db/Error)
  (do
    (try/result (db/run "CREATE TABLE task (title TEXT)"))
    (db/run "INSERT INTO task VALUES (?) RETURNING title" (array/literal db/Value (variant _ Text "draft")))))

; Creates the table and writes the first task in a single transaction.
(fn check [] bool/T
  (match (db/transaction add)
    ((Ok table) (match (db/field table 0 "title") ((Some (Text "draft")) true) (_ false)))
    (_ false)))
```

The callback can return its own error type.
On a returned error or failed release, the wrapper rolls back to the savepoint and then releases it.
If the rollback fails the wrapper stops immediately.

| Failure | Meaning |
| --- | --- |
| `Start error` | SQLite or the adapter refused the savepoint and the callback did not run. |
| `Action cause cleanup` | The callback returned `Err cause`. |
| `Release error cleanup` | SQLite rejected the release after the callback succeeded. |

`cleanup` is `None` if rollback and release both succeeded.
`Some error` preserves the first cleanup error alongside the original failure.
For example, [SQLite can roll back a transaction itself](https://www.sqlite.org/lang_transaction.html#response_to_errors_within_a_transaction), leaving no savepoint to roll back to.

Let the wrapper manage the transaction and propagate statement errors promptly.
Do not issue transaction control statements inside the callback.
A trap bypasses guest cleanup.
After a trap or failed cleanup, the host should finish any active statement and [check the connection state](https://www.sqlite.org/c3ref/get_autocommit.html) before reuse.

## Embed the adapter

Get [the C source](native/dx-sqlite.c) and header from the same revision as the dX dependency.
Compile them into your host and link SQLite and Wasmtime as in [the test script](tools/test-host.sh).
The package uses one connection and one active statement per guest.
Keep that connection and the adapter state alive until all calls finish.

1. Initialize `dx_sqlite db = {.connection = connection};` with an open `sqlite3 *`.
2. Call `dx_sqlite_link(linker, &db)` before instantiating the module and handle any returned Wasmtime error.
3. Run the guest serially.
   Both `database/run` and `database/visit` finalize their statements before returning.
4. After a trap, call `dx_sqlite_finish(&db)` before reusing the connection.
   The host remains responsible for closing the connection.
