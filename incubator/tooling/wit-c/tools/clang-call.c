#include <sqlite3.h>
#include "api.h"
#include "database.h"
#include "wit-command.h"

static int finalized;

// Counts successful releases so a leaked or duplicated guest handle fails the test.
static void sqlite3_drop_stmt(sqlite3_stmt *stmt) {
  if (sqlite3_finalize(stmt) == SQLITE_OK) ++finalized;
}

// Returns no statement for empty input and preserves SQLite's error code on failure.
static bool db_prepare_first(wit_call *c, wit_string input, db_option_own_stmt *out, int32_t *error) {
  const char *sql = wit_terminate(c, input);
  if (!sql) return false;
  *error = sqlite3_prepare_v2(wit_data(c), sql, -1, &out->value, NULL);
  if (*error != SQLITE_OK) return false;
  out->present = out->value != NULL;
  return true;
}

// Requires every prepared statement to be finalized before closing the database.
int main(int argc, char **argv) {
  sqlite3 *db = NULL;
  int rc = sqlite3_open(":memory:", &db);
  if (rc == SQLITE_OK) {
    const wit_provider providers[] = {{&sqlite3_interface, NULL}, {&db_interface, db}};
    rc = wit_command(argc, argv, providers, 2);
  }
  if (sqlite3_close(db) != SQLITE_OK || finalized != 2) return 1;
  return rc;
}
