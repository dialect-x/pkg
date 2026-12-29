#include "app.h"
#include <string.h>

static bool sqlite_failure(dx_sqlite_database_error_t *error) {
  dx_sqlite_database_error_free(error);
  return false;
}

static bool batch(dx_sqlite_database_borrow_statement_t stmt, app_list_u8_t bytes) {
  dx_sqlite_database_error_t error;
  dx_sqlite_database_row_batch_t b;
  if (!dx_sqlite_database_method_statement_reset(stmt, &error)) return sqlite_failure(&error);
  if (!dx_sqlite_database_method_statement_next_rows(stmt, 3, &b, &error)) return sqlite_failure(&error);
  const dx_sqlite_database_value_t *v = b.cells.ptr;
  bool ok = b.done && b.rows == 2 && b.columns == 2 && b.cells.len == 4 &&
    v && v[0].tag == DX_SQLITE_DATABASE_VALUE_BLOB &&
    v[0].val.blob.len == bytes.len && v[0].val.blob.ptr &&
    bytes.ptr && memcmp(v[0].val.blob.ptr, bytes.ptr, bytes.len) == 0 &&
    v[1].tag == DX_SQLITE_DATABASE_VALUE_INTEGER && v[1].val.integer == 7 &&
    v[2].tag == DX_SQLITE_DATABASE_VALUE_BLOB && v[2].val.blob.len == 2 &&
    v[2].val.blob.ptr && memcmp(v[2].val.blob.ptr, "\x00\xff", 2) == 0 &&
    v[3].tag == DX_SQLITE_DATABASE_VALUE_INTEGER && v[3].val.integer == -2;
  dx_sqlite_database_row_batch_free(&b);
  return ok;
}

static bool query(dx_sqlite_database_borrow_statement_t stmt, app_list_u8_t bytes) {
  dx_sqlite_database_error_t error;
  dx_sqlite_database_value_t input = {.tag = DX_SQLITE_DATABASE_VALUE_BLOB, .val.blob = bytes};
  if (!dx_sqlite_database_method_statement_bind(stmt, 1, &input, &error)) return sqlite_failure(&error);
  dx_sqlite_database_state_t step;
  if (!dx_sqlite_database_method_statement_step(stmt, &step, &error)) return sqlite_failure(&error);
  if (step != DX_SQLITE_DATABASE_STATE_ROW) return false;
  dx_sqlite_database_value_t output;
  if (!dx_sqlite_database_method_statement_column(stmt, 0, &output, &error)) return sqlite_failure(&error);
  bool equal = output.tag == DX_SQLITE_DATABASE_VALUE_BLOB && output.val.blob.len == bytes.len &&
    !memcmp(output.val.blob.ptr, bytes.ptr, bytes.len);
  dx_sqlite_database_value_free(&output);
  return equal && batch(stmt, bytes);
}

static bool round_trip(app_list_u8_t bytes) {
  app_string_t path, sql;
  app_string_set(&path, ":memory:");
  app_string_set(&sql, "SELECT ?1, 7 UNION ALL SELECT X'00ff', -2; SELECT 42");
  dx_sqlite_database_own_connection_t db;
  dx_sqlite_database_error_t error;
  if (!dx_sqlite_database_open(&path, DX_SQLITE_DATABASE_MODE_CREATE, &db, &error)) return sqlite_failure(&error);
  dx_sqlite_database_option_prepared_t next;
  bool ok = dx_sqlite_database_method_connection_prepare_next(dx_sqlite_database_borrow_connection(db), &sql,
    DX_SQLITE_DATABASE_PREPARE_FLAGS_PERSISTENT, &next, &error);
  dx_sqlite_database_connection_drop_own(db);
  if (!ok) return sqlite_failure(&error);
  if (!next.is_some) return false;
  const char suffix[] = " SELECT 42";
  app_string_t *tail = &next.val.tail;
  ok = tail->len == sizeof suffix - 1 && !memcmp(tail->ptr, suffix, tail->len);
  app_string_free(tail);
  ok = ok && query(dx_sqlite_database_borrow_statement(next.val.statement), bytes);
  dx_sqlite_database_statement_drop_own(next.val.statement);
  return ok;
}

// Passes a snapshot from anonymous memory through a bound SQLite parameter.
bool exports_wasi_cli_run_run(void) {
  dx_mmap_mapping_system_error_t error;
  dx_mmap_mapping_own_region_t region;
  if (!dx_mmap_mapping_anonymous(8, DX_MMAP_MAPPING_SHARING_PRIVATE,
                                 DX_MMAP_MAPPING_PROTECTION_READ_WRITE, &region, &error)) {
    dx_mmap_mapping_system_error_free(&error);
    return false;
  }
  dx_mmap_mapping_borrow_region_t view = dx_mmap_mapping_borrow_region(region);
  uint8_t raw[] = {255, 0, 1, 128};
  app_list_u8_t input = {raw, sizeof raw}, bytes;
  bool ok = dx_mmap_mapping_method_region_write(view, 2, &input, &error) &&
    dx_mmap_mapping_method_region_read(view, 2, sizeof raw, &bytes, &error);
  dx_mmap_mapping_region_drop_own(region);
  if (!ok) {
    dx_mmap_mapping_system_error_free(&error);
    return false;
  }
  ok = bytes.len == sizeof raw && !memcmp(bytes.ptr, raw, sizeof raw) && round_trip(bytes);
  app_list_u8_free(&bytes);
  return ok;
}
