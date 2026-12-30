#include <sqlite3.h>
#include <string.h>
#include "api.h"

// Keep the C byte count tied to the terminated input instead of accepting an independent guest length.
static int prepare_first(sqlite3 *db, const char *sql, sqlite3_stmt **stmt, const char **tail) {
  return sqlite3_prepare_v2(db, sql, -1, stmt, tail);
}

#include "database.h"
#include "wit-command.h"

static int finalized, closed, blobs, strings;

// Checks the text of each string as the guest releases it.
static void sqlite3_drop_str(sqlite3_str *builder) {
  char *text = sqlite3_str_finish(builder);
  if (text && strcmp(text, strings ? "xyz" : "abc") == 0) ++strings;
  sqlite3_free(text);
}

// Requires guests to release each statement before closing its database.
static void sqlite3_drop_connection(sqlite3 *db) {
  int rc = sqlite3_close(db);
  if (rc == SQLITE_OK) ++closed;
  if (rc == SQLITE_BUSY) sqlite3_close_v2(db);
}

// Counts successful releases so a leaked or duplicated guest handle fails the test.
static void sqlite3_drop_stmt(sqlite3_stmt *stmt) {
  if (sqlite3_finalize(stmt) == SQLITE_OK) ++finalized;
}

// Checks that the borrowed write target can still be closed exactly once.
static void sqlite3_drop_blob(sqlite3_blob *blob) {
  if (sqlite3_blob_close(blob) == SQLITE_OK) ++blobs;
}

// Counts both live connections and the handle SQLite returned with SQLITE_CANTOPEN.
int main(int argc, char **argv) {
  const wit_provider providers[] = {{&sqlite3_interface, NULL}, {&db_interface, NULL}};
  int rc = wit_command(argc, argv, providers, 2);
  return finalized == 6 && closed == 3 && blobs == 1 && strings == 2 ? rc : 1;
}
