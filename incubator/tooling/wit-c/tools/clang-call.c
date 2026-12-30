#include <sqlite3.h>
#include "api.h"
#include "database.h"
#include "wit-command.h"

static int finalized, closed, blobs;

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

// Opens the guest's test row for incremental writes.
static bool db_open_blob(wit_call *c, db_connection *db, db_blob **out, int32_t *error) {
  (void)c;
  *error = sqlite3_blob_open(db, "main", "t", "y", 1, 1, out);
  return *error == SQLITE_OK;
}

// Releases the handle that sqlite3_open can return even when opening fails.
static bool db_open_memory(wit_call *c, db_connection **out, int32_t *error) {
  (void)c;
  *error = sqlite3_open(":memory:", out);
  if (*error == SQLITE_OK) return true;
  sqlite3_close(*out);
  *out = NULL;
  return false;
}

// Returns no statement for empty input and preserves SQLite's error code on failure.
static bool db_prepare_first(wit_call *c, db_connection *db, wit_string input,
                             db_option_own_stmt *out, int32_t *error) {
  const char *sql = wit_terminate(c, input);
  if (!sql) return false;
  *error = sqlite3_prepare_v2(db, sql, -1, &out->value, NULL);
  if (*error != SQLITE_OK) return false;
  out->present = out->value != NULL;
  return true;
}

// Verifies all resource destructors independently of the guest's exit status.
int main(int argc, char **argv) {
  const wit_provider providers[] = {{&sqlite3_interface, NULL}, {&db_interface, NULL}};
  int rc = wit_command(argc, argv, providers, 2);
  return finalized == 4 && closed == 2 && blobs == 1 ? rc : 1;
}
