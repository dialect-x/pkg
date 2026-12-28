#ifndef DX_SQLITE_H
#define DX_SQLITE_H

#include <sqlite3.h>
#include <wasmtime.h>

// Borrows a connection for one guest instance and owns its active statement.
// Initialize statement to NULL and keep the state alive through store and linker teardown.
typedef struct {
  sqlite3 *connection;
  sqlite3_stmt *statement;
} dx_sqlite;

// Registers the SQLite request function for a trusted guest.
wasmtime_error_t *dx_sqlite_link(wasmtime_linker_t *linker, dx_sqlite *db);

// Releases any statement left open by a trap before the connection is reused or closed.
int dx_sqlite_finish(dx_sqlite *db);

#endif
