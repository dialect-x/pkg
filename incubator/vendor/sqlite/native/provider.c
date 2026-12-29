#include <limits.h>
#include <sqlite3.h>
#include <stdlib.h>
#include <string.h>

#include "sqlite.h"

#if SQLITE_VERSION_NUMBER < 3037000
#error "This provider requires SQLite 3.37 or later"
#endif

// Each open native handle retains its connections even if the guest drops the owners first.
struct sql_connection {
  sqlite3 *db;
  size_t refs;
  bool reserved;
};

struct sql_statement {
  sql_connection *owner;
  sqlite3_stmt *stmt;
};

static bool failure(sql_error *error, int code, const char *reason) {
  *error = (sql_error){code, code, wit_text(reason)};
  return false;
}

static bool checked(wit_string text, wit_string *out, sql_error *error) {
  if (!wit_valid_text(text)) return failure(error, SQLITE_MISMATCH, "Expected UTF-8 text");
  *out = text;
  return true;
}

static bool optional_text(const char *text, wit_option_string *out, sql_error *error) {
  out->present = text != NULL;
  return !text || checked(wit_text(text), &out->value, error);
}

static bool status(wit_call *c, sqlite3 *db, int rc, sql_error *error) {
  if (rc == SQLITE_OK) return true;
  int primary = rc & 255;
  int extended = db ? sqlite3_extended_errcode(db) : rc;
  wit_string message = wit_text(sqlite3_errstr(rc));
  if (db && (extended & 255) == primary) {
    wit_string detail = wit_text(sqlite3_errmsg(db));
    if (wit_valid_text(detail)) message = wit_copy(c, detail);
  } else {
    extended = rc;
  }
  *error = (sql_error){primary, extended, message};
  return false;
}

static const char *terminated(wit_call *c, wit_string s, sql_error *error) {
  if (s.size > INT_MAX) {
    failure(error, SQLITE_TOOBIG, "String exceeds SQLite byte count");
    return NULL;
  }
  const char *text = wit_terminate(c, s);
  if (!text) failure(error, SQLITE_MISUSE, "Embedded NUL");
  return text;
}

static bool sql_complete(wit_call *c, wit_string sql, bool *out, sql_error *error) {
  const char *source = terminated(c, sql, error);
  if (!source) return false;
  int rc = sqlite3_complete(source);
  if (rc == SQLITE_NOMEM) return status(c, NULL, rc, error);
  *out = rc != 0;
  return true;
}

static bool sql_open(wit_call *c, wit_string path, sql_mode mode, sql_connection **out, sql_error *error) {
  const char *name = terminated(c, path, error);
  if (!name) return false;
  sql_connection *conn = calloc(1, sizeof *conn);
  if (!conn) return failure(error, SQLITE_NOMEM, "Cannot allocate connection");
  int flags = mode == sql_mode_read_only ? SQLITE_OPEN_READONLY : SQLITE_OPEN_READWRITE;
  if (mode == sql_mode_create) flags |= SQLITE_OPEN_CREATE;
  int rc = sqlite3_open_v2(name, &conn->db, flags, NULL);
  if (!status(c, conn->db, rc, error)) {
    sqlite3_close(conn->db);
    free(conn);
    return false;
  }
  conn->refs = 1;
  *out = conn;
  return true;
}

static void sql_drop_connection(sql_connection *conn) {
  if (--conn->refs) return;
  if (conn->db) sqlite3_close_v2(conn->db);
  free(conn);
}

// Explicit close reports the result while the owner is still alive.
// A resource destructor releases the same reference without an error output.
static bool release_owner(wit_call *c, sql_connection **owner, int rc, sql_error *error) {
  bool ok = !error || status(c, (*owner)->db, rc, error);
  sql_drop_connection(*owner);
  *owner = NULL;
  return ok;
}

static bool connected(sql_connection *conn, sql_error *error) {
  if (conn->reserved) return failure(error, SQLITE_BUSY, "Connection reserved for backup");
  return conn->db || failure(error, SQLITE_MISUSE, "Closed database");
}

static bool sql_connection_close(wit_call *c, sql_connection *conn, sql_error *error) {
  if (!connected(conn, error)) return false;
  int rc = sqlite3_close(conn->db);
  if (rc != SQLITE_OK) return status(c, conn->db, rc, error);
  conn->db = NULL;
  return true;
}

static bool sql_connection_exec(wit_call *c, sql_connection *conn, wit_string sql, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *source = terminated(c, sql, error);
  return source && status(c, conn->db, sqlite3_exec(conn->db, source, NULL, NULL, NULL), error);
}

static bool sql_connection_changes(wit_call *c, sql_connection *conn, int64_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_changes64(conn->db);
  return true;
}

static bool sql_connection_total_changes(wit_call *c, sql_connection *conn, int64_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_total_changes64(conn->db);
  return true;
}

static bool sql_connection_last_insert_rowid(wit_call *c, sql_connection *conn, int64_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_last_insert_rowid(conn->db);
  return true;
}

static bool sql_connection_autocommit(wit_call *c, sql_connection *conn, bool *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_get_autocommit(conn->db) != 0;
  return true;
}

static bool sql_connection_error_code(wit_call *c, sql_connection *conn, int32_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_errcode(conn->db) & 255;
  return true;
}

static bool sql_connection_extended_error_code(wit_call *c, sql_connection *conn, int32_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  *out = sqlite3_extended_errcode(conn->db);
  return true;
}

static bool sql_connection_error_message(wit_call *c, sql_connection *conn, wit_string *out, sql_error *error) {
  (void)c;
  return connected(conn, error) && checked(wit_text(sqlite3_errmsg(conn->db)), out, error);
}

static bool sql_connection_set_last_insert_rowid(wit_call *c, sql_connection *conn, int64_t rowid,
                                                 sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  sqlite3_set_last_insert_rowid(conn->db, rowid);
  return true;
}

static bool sql_connection_busy_timeout(wit_call *c, sql_connection *conn, int32_t ms, sql_error *error) {
  return connected(conn, error) && status(c, conn->db, sqlite3_busy_timeout(conn->db, ms), error);
}

static bool sql_connection_read_only(wit_call *c, sql_connection *conn, wit_string schema,
                                     wit_option_bool *out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *name = terminated(c, schema, error);
  if (!name) return false;
  int mode = sqlite3_db_readonly(conn->db, name);
  *out = (wit_option_bool){mode >= 0, mode == 1};
  return true;
}

static bool sql_connection_txn_state(wit_call *c, sql_connection *conn, wit_string schema,
                                     sql_transaction *out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *name = terminated(c, schema, error);
  if (!name) return false;
  switch (sqlite3_txn_state(conn->db, name)) {
    case SQLITE_TXN_NONE: *out = sql_transaction_none; break;
    case SQLITE_TXN_READ: *out = sql_transaction_read; break;
    case SQLITE_TXN_WRITE: *out = sql_transaction_write; break;
    default: *out = sql_transaction_unknown;
  }
  return true;
}

static bool sql_connection_filename(wit_call *c, sql_connection *conn, wit_string schema,
                                    wit_option_string *out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *name = terminated(c, schema, error);
  return name && optional_text(sqlite3_db_filename(conn->db, name), out, error);
}

static bool sql_connection_limit(wit_call *c, sql_connection *conn, sql_category kind, int32_t value,
                                 int32_t *out, sql_error *error) {
  (void)c;
  if (!connected(conn, error)) return false;
  static const int categories[] = {
    [sql_category_length] = SQLITE_LIMIT_LENGTH,
    [sql_category_sql_length] = SQLITE_LIMIT_SQL_LENGTH,
    [sql_category_column] = SQLITE_LIMIT_COLUMN,
    [sql_category_expr_depth] = SQLITE_LIMIT_EXPR_DEPTH,
    [sql_category_compound_select] = SQLITE_LIMIT_COMPOUND_SELECT,
    [sql_category_vdbe_op] = SQLITE_LIMIT_VDBE_OP,
    [sql_category_function_arg] = SQLITE_LIMIT_FUNCTION_ARG,
    [sql_category_attached] = SQLITE_LIMIT_ATTACHED,
    [sql_category_like_pattern_length] = SQLITE_LIMIT_LIKE_PATTERN_LENGTH,
    [sql_category_variable_number] = SQLITE_LIMIT_VARIABLE_NUMBER,
    [sql_category_trigger_depth] = SQLITE_LIMIT_TRIGGER_DEPTH,
    [sql_category_worker_threads] = SQLITE_LIMIT_WORKER_THREADS,
  };
  *out = sqlite3_limit(conn->db, categories[kind], value);
  return true;
}

static bool sql_connection_wal_checkpoint(wit_call *c, sql_connection *conn, wit_string schema,
                                          sql_checkpoint_mode mode, sql_checkpoint *out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *name = terminated(c, schema, error);
  if (!name) return false;
  static const int modes[] = {
    [sql_checkpoint_mode_passive] = SQLITE_CHECKPOINT_PASSIVE,
    [sql_checkpoint_mode_full] = SQLITE_CHECKPOINT_FULL,
    [sql_checkpoint_mode_restart] = SQLITE_CHECKPOINT_RESTART,
    [sql_checkpoint_mode_truncate] = SQLITE_CHECKPOINT_TRUNCATE,
  };
  int log = -1, done = -1;
  int rc = sqlite3_wal_checkpoint_v2(conn->db, name, modes[mode], &log, &done);
  *out = (sql_checkpoint){log, done};
  return status(c, conn->db, rc, error);
}

struct sql_backup {
  sqlite3_backup *copy;
  sql_connection *destination;
  sql_connection *source;
};

static bool sql_connection_backup_init(wit_call *c, sql_connection *destination, wit_string destination_schema,
                                       sql_connection *source, wit_string source_schema,
                                       sql_backup **out, sql_error *error) {
  if (!connected(destination, error) || !connected(source, error)) return false;
  // No existing statement, blob or other backup may use the destination until finish.
  if (destination->refs != 1) return failure(error, SQLITE_BUSY, "Backup destination has active handles");
  const char *to = terminated(c, destination_schema, error);
  if (!to) return false;
  const char *from = terminated(c, source_schema, error);
  if (!from) return false;
  sql_backup *b = malloc(sizeof *b);
  if (!b) return failure(error, SQLITE_NOMEM, "Cannot allocate backup");
  sqlite3_backup *copy = sqlite3_backup_init(destination->db, to, source->db, from);
  if (!copy) {
    free(b);
    return status(c, destination->db, sqlite3_errcode(destination->db), error);
  }
  destination->reserved = true;
  ++destination->refs;
  ++source->refs;
  *b = (sql_backup){copy, destination, source};
  *out = b;
  return true;
}

static bool copying(sql_backup *b, sql_error *error) {
  return b->copy || failure(error, SQLITE_MISUSE, "Finished backup");
}

static bool sql_backup_step(wit_call *c, sql_backup *b, int32_t pages, sql_backup_state *out, sql_error *error) {
  if (!copying(b, error)) return false;
  int rc = sqlite3_backup_step(b->copy, pages);
  // Even the destination's error accessors must wait until sqlite3_backup_finish.
  if (rc != SQLITE_OK && rc != SQLITE_DONE) return status(c, NULL, rc, error);
  *out = rc == SQLITE_DONE ? sql_backup_state_done : sql_backup_state_more;
  return true;
}

static bool sql_backup_remaining(wit_call *c, sql_backup *b, int32_t *out, sql_error *error) {
  (void)c;
  if (!copying(b, error)) return false;
  *out = sqlite3_backup_remaining(b->copy);
  return true;
}

static bool sql_backup_page_count(wit_call *c, sql_backup *b, int32_t *out, sql_error *error) {
  (void)c;
  if (!copying(b, error)) return false;
  *out = sqlite3_backup_pagecount(b->copy);
  return true;
}

static bool sql_backup_finish(wit_call *c, sql_backup *b, sql_error *error) {
  if (!copying(b, error)) return false;
  int rc = sqlite3_backup_finish(b->copy);
  b->copy = NULL;
  b->destination->reserved = false;
  sql_drop_connection(b->source);
  b->source = NULL;
  return release_owner(c, &b->destination, rc, error);
}

static void sql_drop_backup(sql_backup *b) {
  if (b->copy) sql_backup_finish(NULL, b, NULL);
  free(b);
}

static bool sql_connection_prepare_next(wit_call *c, sql_connection *conn, wit_string sql,
                                        sql_prepare_flags options, sql_option_prepared *out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *source = terminated(c, sql, error), *tail;
  if (!source) return false;
  unsigned flags = 0;
  if (options & sql_prepare_flags_persistent) flags |= SQLITE_PREPARE_PERSISTENT;
  if (options & sql_prepare_flags_no_vtab) flags |= SQLITE_PREPARE_NO_VTAB;
  sqlite3_stmt *stmt = NULL;
  int rc = sqlite3_prepare_v3(conn->db, source, (int)sql.size, flags, &stmt, &tail);
  if (!status(c, conn->db, rc, error)) return false;
  if (!stmt) {
    *out = (sql_option_prepared){0};
    return true;
  }
  sql_statement *s = malloc(sizeof *s);
  if (!s) {
    sqlite3_finalize(stmt);
    return failure(error, SQLITE_NOMEM, "Cannot allocate statement");
  }
  ++conn->refs;
  *s = (sql_statement){conn, stmt};
  // SQLite points into the terminated input, which stays alive until the binding copies the result.
  wit_string rest = {tail, sql.size - (size_t)(tail - source)};
  *out = (sql_option_prepared){true, {s, rest}};
  return true;
}

static bool sql_connection_prepare(wit_call *c, sql_connection *conn, wit_string sql,
                                   sql_statement **out, sql_error *error) {
  sql_option_prepared next;
  if (!sql_connection_prepare_next(c, conn, sql, 0, &next, error)) return false;
  if (!next.present) return failure(error, SQLITE_MISUSE, "Expected a statement");
  const char *tail = next.value.f_tail.data;
  while (*tail == ' ' || (*tail >= '\t' && *tail <= '\r')) ++tail;
  if (*tail) {
    sql_drop_statement(next.value.f_statement);
    return failure(error, SQLITE_MISUSE, "Trailing SQL");
  }
  *out = next.value.f_statement;
  return true;
}

static void sql_drop_statement(sql_statement *s) {
  if (s->stmt) sql_statement_finalize(NULL, s, NULL);
  free(s);
}

static bool active(sql_statement *s, sql_error *error) {
  return s->stmt || failure(error, SQLITE_MISUSE, "Finalized statement");
}

static bool sql_statement_finalize(wit_call *c, sql_statement *s, sql_error *error) {
  if (!active(s, error)) return false;
  int rc = sqlite3_finalize(s->stmt);
  s->stmt = NULL;
  return release_owner(c, &s->owner, rc, error);
}

static bool sql_statement_reset(wit_call *c, sql_statement *s, sql_error *error) {
  return active(s, error) && status(c, s->owner->db, sqlite3_reset(s->stmt), error);
}

static bool sql_statement_clear_bindings(wit_call *c, sql_statement *s, sql_error *error) {
  return active(s, error) && status(c, s->owner->db, sqlite3_clear_bindings(s->stmt), error);
}

static bool sql_statement_bind(wit_call *c, sql_statement *s, uint32_t slot, sql_value item, sql_error *error) {
  if (!active(s, error)) return false;
  if (!slot || slot > INT_MAX) return failure(error, SQLITE_RANGE, "Invalid parameter index");
  int i = (int)slot, rc = SQLITE_MISUSE;
  switch (item.tag) {
    case sql_value_integer: rc = sqlite3_bind_int64(s->stmt, i, item.of.f_integer); break;
    case sql_value_real: rc = sqlite3_bind_double(s->stmt, i, item.of.f_real); break;
    case sql_value_null: rc = sqlite3_bind_null(s->stmt, i); break;
    case sql_value_text: {
      wit_string text = item.of.f_text;
      rc = sqlite3_bind_text64(s->stmt, i, text.size ? text.data : "", text.size, SQLITE_TRANSIENT, SQLITE_UTF8);
      break;
    }
    case sql_value_blob: {
      wit_bytes bytes = item.of.f_blob;
      const uint8_t empty = 0;
      rc = sqlite3_bind_blob64(s->stmt, i, bytes.size ? bytes.data : &empty, bytes.size, SQLITE_TRANSIENT);
      break;
    }
  }
  return status(c, s->owner->db, rc, error);
}

static bool sql_statement_step(wit_call *c, sql_statement *s, sql_state *out, sql_error *error) {
  if (!active(s, error)) return false;
  int rc = sqlite3_step(s->stmt);
  if (rc != SQLITE_ROW && rc != SQLITE_DONE) return status(c, s->owner->db, rc, error);
  *out = rc == SQLITE_ROW ? sql_state_row : sql_state_done;
  return true;
}

static bool sql_statement_parameter_count(wit_call *c, sql_statement *s, uint32_t *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  *out = (uint32_t)sqlite3_bind_parameter_count(s->stmt);
  return true;
}

static bool sql_statement_column_count(wit_call *c, sql_statement *s, uint32_t *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  *out = (uint32_t)sqlite3_column_count(s->stmt);
  return true;
}

static bool sql_statement_data_count(wit_call *c, sql_statement *s, uint32_t *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  *out = (uint32_t)sqlite3_data_count(s->stmt);
  return true;
}

static bool sql_statement_read_only(wit_call *c, sql_statement *s, bool *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  *out = sqlite3_stmt_readonly(s->stmt) != 0;
  return true;
}

static bool sql_statement_busy(wit_call *c, sql_statement *s, bool *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  *out = sqlite3_stmt_busy(s->stmt) != 0;
  return true;
}

static bool sql_statement_parameter_name(wit_call *c, sql_statement *s, uint32_t slot,
                                         wit_option_string *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  if (!slot || slot > (uint32_t)sqlite3_bind_parameter_count(s->stmt))
    return failure(error, SQLITE_RANGE, "Invalid parameter index");
  return optional_text(sqlite3_bind_parameter_name(s->stmt, (int)slot), out, error);
}

static bool sql_statement_parameter_index(wit_call *c, sql_statement *s, wit_string name,
                                          wit_option_u32 *out, sql_error *error) {
  if (!active(s, error)) return false;
  const char *key = terminated(c, name, error);
  if (!key) return false;
  int index = sqlite3_bind_parameter_index(s->stmt, key);
  *out = (wit_option_u32){index != 0, (uint32_t)index};
  return true;
}

static bool sql_statement_bind_named(wit_call *c, sql_statement *s, wit_string name, sql_value item,
                                     sql_error *error) {
  wit_option_u32 slot;
  if (!sql_statement_parameter_index(c, s, name, &slot, error)) return false;
  if (!slot.present) return failure(error, SQLITE_RANGE, "Unknown parameter name");
  return sql_statement_bind(c, s, slot.value, item, error);
}

static bool sql_statement_bind_zeroblob(wit_call *c, sql_statement *s, uint32_t slot, uint64_t size,
                                        sql_error *error) {
  if (!active(s, error)) return false;
  if (!slot || slot > INT_MAX) return failure(error, SQLITE_RANGE, "Invalid parameter index");
  return status(c, s->owner->db, sqlite3_bind_zeroblob64(s->stmt, (int)slot, size), error);
}

static bool metadata(sql_statement *s, uint32_t index, sql_error *error) {
  return active(s, error) && (index < (uint32_t)sqlite3_column_count(s->stmt) ||
                              failure(error, SQLITE_RANGE, "Invalid column index"));
}

static bool sql_statement_column_name(wit_call *c, sql_statement *s, uint32_t index,
                                      wit_string *out, sql_error *error) {
  if (!metadata(s, index, error)) return false;
  const char *name = sqlite3_column_name(s->stmt, (int)index);
  if (!name) return status(c, s->owner->db, SQLITE_NOMEM, error);
  return checked(wit_text(name), out, error);
}

static bool sql_statement_column_decltype(wit_call *c, sql_statement *s, uint32_t index,
                                          wit_option_string *out, sql_error *error) {
  (void)c;
  return metadata(s, index, error) && optional_text(sqlite3_column_decltype(s->stmt, (int)index), out, error);
}

static bool sql_statement_sql(wit_call *c, sql_statement *s, wit_string *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  const char *sql = sqlite3_sql(s->stmt);
  if (!sql) return failure(error, SQLITE_ERROR, "SQL text unavailable");
  *out = wit_text(sql);
  return true;
}

static bool sql_statement_expanded_sql(wit_call *c, sql_statement *s, wit_string *out, sql_error *error) {
  if (!active(s, error)) return false;
  char *sql = sqlite3_expanded_sql(s->stmt);
  if (!sql) return failure(error, SQLITE_ERROR, "Cannot expand SQL");
  *out = wit_copy(c, wit_text(sql));
  sqlite3_free(sql);
  return true;
}

static bool sql_statement_status(wit_call *c, sql_statement *s, sql_counter metric, bool reset,
                                 int32_t *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  static const int counters[] = {
    [sql_counter_fullscan_step] = SQLITE_STMTSTATUS_FULLSCAN_STEP,
    [sql_counter_sort] = SQLITE_STMTSTATUS_SORT,
    [sql_counter_autoindex] = SQLITE_STMTSTATUS_AUTOINDEX,
    [sql_counter_vm_step] = SQLITE_STMTSTATUS_VM_STEP,
    [sql_counter_reprepare] = SQLITE_STMTSTATUS_REPREPARE,
    [sql_counter_run] = SQLITE_STMTSTATUS_RUN,
    [sql_counter_filter_miss] = SQLITE_STMTSTATUS_FILTER_MISS,
    [sql_counter_filter_hit] = SQLITE_STMTSTATUS_FILTER_HIT,
    [sql_counter_memused] = SQLITE_STMTSTATUS_MEMUSED,
  };
  *out = sqlite3_stmt_status(s->stmt, counters[metric], reset);
  return true;
}

static bool sql_statement_column_type(wit_call *c, sql_statement *s, uint32_t index,
                                      sql_storage *out, sql_error *error) {
  (void)c;
  if (!active(s, error)) return false;
  if (index >= (uint32_t)sqlite3_data_count(s->stmt)) return failure(error, SQLITE_RANGE, "No current column");
  switch (sqlite3_column_type(s->stmt, (int)index)) {
    case SQLITE_INTEGER: *out = sql_storage_integer; break;
    case SQLITE_FLOAT: *out = sql_storage_real; break;
    case SQLITE_TEXT: *out = sql_storage_text; break;
    case SQLITE_BLOB: *out = sql_storage_blob; break;
    case SQLITE_NULL: *out = sql_storage_null; break;
    default: return failure(error, SQLITE_MISMATCH, "Unknown storage class");
  }
  return true;
}

static bool sql_statement_column(wit_call *c, sql_statement *s, uint32_t index, sql_value *out, sql_error *error) {
  sql_storage type;
  if (!sql_statement_column_type(c, s, index, &type, error)) return false;
  int i = (int)index;
  switch (type) {
    case sql_storage_null: out->tag = sql_value_null; break;
    case sql_storage_integer:
      out->tag = sql_value_integer;
      out->of.f_integer = sqlite3_column_int64(s->stmt, i);
      break;
    case sql_storage_real:
      out->tag = sql_value_real;
      out->of.f_real = sqlite3_column_double(s->stmt, i);
      break;
    case sql_storage_text: {
      const char *data = (const char *)sqlite3_column_text(s->stmt, i);
      if (!data) return status(c, s->owner->db, SQLITE_NOMEM, error);
      out->tag = sql_value_text;
      return checked((wit_string){data, (size_t)sqlite3_column_bytes(s->stmt, i)}, &out->of.f_text, error);
    }
    case sql_storage_blob: {
      const void *data = sqlite3_column_blob(s->stmt, i);
      if (!data && sqlite3_errcode(s->owner->db) == SQLITE_NOMEM)
        return status(c, s->owner->db, SQLITE_NOMEM, error);
      out->tag = sql_value_blob;
      out->of.f_blob = (wit_bytes){data, (size_t)sqlite3_column_bytes(s->stmt, i)};
      break;
    }
  }
  return true;
}

static bool read_row(wit_call *c, sql_statement *s, sql_value *values, size_t count, sql_error *error) {
  for (size_t i = 0; i < count; ++i)
    if (!sql_statement_column(c, s, (uint32_t)i, &values[i], error)) return false;
  return true;
}

static bool sql_statement_next_row(wit_call *c, sql_statement *s, sql_step_result *out, sql_error *error) {
  sql_state state = sql_state_done;
  if (!sql_statement_step(c, s, &state, error)) return false;
  if (state == sql_state_done) {
    out->tag = sql_step_result_done;
    return true;
  }
  int n = sqlite3_data_count(s->stmt);
  sql_value *values = wit_alloc(c, (size_t)n * sizeof *values);
  if (!values) return false;
  if (!read_row(c, s, values, (size_t)n, error)) return false;
  out->tag = sql_step_result_row;
  out->of.f_row = (sql_list_value){values, (size_t)n};
  return true;
}

// The next SQLite step invalidates the current row's text and blob pointers.
// Stop at a large value so the final row can borrow its storage until the callback returns.
static bool retain_payloads(wit_call *c, sql_value *values, size_t count, size_t *room) {
  for (size_t i = 0; i < count; ++i) {
    sql_value *v = &values[i];
    bool text = v->tag == sql_value_text;
    if (!text && v->tag != sql_value_blob) continue;
    size_t n = text ? v->of.f_text.size : v->of.f_blob.size;
    if (n >= *room) {
      *room = 0;
      break;
    }
    void *copy = NULL;
    if (n) {
      copy = wit_alloc(c, n);
      if (!copy) return false;
      const void *source = text ? (const void *)v->of.f_text.data : (const void *)v->of.f_blob.data;
      memcpy(copy, source, n);
      *room -= n;
    }
    if (text) v->of.f_text.data = copy;
    else v->of.f_blob.data = copy;
  }
  return true;
}

static bool sql_statement_next_rows(wit_call *c, sql_statement *s, uint32_t limit,
                                    sql_row_batch *out, sql_error *error) {
  if (!active(s, error)) return false;
  if (!limit) return failure(error, SQLITE_RANGE, "Expected a positive row limit");
  sql_value *values = NULL;
  // Bound retained payloads and cell storage independently of the guest's limit.
  enum { batch_cells = 1024, payload_bytes = 4096 };
  size_t width = 0, room = payload_bytes;
  uint32_t n = 0;
  bool done = false;
  while (n < limit && room) {
    sql_state state = sql_state_done;
    if (!sql_statement_step(c, s, &state, error)) return false;
    if (state == sql_state_done) {
      done = true;
      if (!n) width = (size_t)sqlite3_column_count(s->stmt);
      break;
    }
    size_t columns = (size_t)sqlite3_data_count(s->stmt);
    if (!n) {
      // SQLite may recompile a statement on its first step after a schema change.
      width = columns;
      size_t capacity = batch_cells / (width ? width : 1);
      if (limit > capacity) limit = capacity ? (uint32_t)capacity : 1;
      values = wit_alloc(c, limit * width * sizeof *values);
      if (!values) return false;
    }
    if (columns != width) return failure(error, SQLITE_SCHEMA, "Column count changed during scan");
    sql_value *row = values + n * width;
    if (!read_row(c, s, row, width, error)) return false;
    ++n;
    if (n < limit && !retain_payloads(c, row, width, &room)) return false;
  }
  *out = (sql_row_batch){
    .f_rows = n, .f_columns = (uint32_t)width, .f_cells = {values, n * width}, .f_done = done
  };
  return true;
}

struct sql_blob_handle {
  sql_connection *owner;
  sqlite3_blob *blob;
};

static bool sql_connection_blob_open(wit_call *c, sql_connection *conn, wit_string schema, wit_string table,
                                     wit_string column, int64_t rowid, bool writable,
                                     sql_blob_handle **out, sql_error *error) {
  if (!connected(conn, error)) return false;
  const char *db = terminated(c, schema, error);
  if (!db) return false;
  const char *name = terminated(c, table, error);
  if (!name) return false;
  const char *field = terminated(c, column, error);
  if (!field) return false;
  sql_blob_handle *handle = malloc(sizeof *handle);
  if (!handle) return failure(error, SQLITE_NOMEM, "Cannot allocate blob handle");
  int rc = sqlite3_blob_open(conn->db, db, name, field, rowid, writable, &handle->blob);
  if (!status(c, conn->db, rc, error)) {
    free(handle);
    return false;
  }
  ++conn->refs;
  handle->owner = conn;
  *out = handle;
  return true;
}

static void sql_drop_blob_handle(sql_blob_handle *handle) {
  if (handle->blob) sql_blob_handle_close(NULL, handle, NULL);
  free(handle);
}

static bool opened(sql_blob_handle *handle, sql_error *error) {
  return handle->blob || failure(error, SQLITE_MISUSE, "Closed blob");
}

static bool sql_blob_handle_close(wit_call *c, sql_blob_handle *handle, sql_error *error) {
  if (!opened(handle, error)) return false;
  int rc = sqlite3_blob_close(handle->blob);
  handle->blob = NULL;
  return release_owner(c, &handle->owner, rc, error);
}

static bool sql_blob_handle_reopen(wit_call *c, sql_blob_handle *handle, int64_t rowid, sql_error *error) {
  return opened(handle, error) && status(c, handle->owner->db, sqlite3_blob_reopen(handle->blob, rowid), error);
}

static bool sql_blob_handle_bytes(wit_call *c, sql_blob_handle *handle, uint32_t *out, sql_error *error) {
  (void)c;
  if (!opened(handle, error)) return false;
  *out = (uint32_t)sqlite3_blob_bytes(handle->blob);
  return true;
}

static bool sql_blob_handle_read(wit_call *c, sql_blob_handle *handle, uint32_t offset, uint32_t length,
                                 wit_bytes *out, sql_error *error) {
  if (!opened(handle, error)) return false;
  if (offset > INT_MAX || length > INT_MAX - offset)
    return failure(error, SQLITE_ERROR, "Invalid blob range");
  // Let SQLite report SQLITE_ABORT for an expired handle before classifying a bad range.
  uint32_t size = (uint32_t)sqlite3_blob_bytes(handle->blob);
  if (offset + length > size) {
    unsigned char unused;
    int rc = sqlite3_blob_read(handle->blob, &unused, 0, 0);
    if (rc != SQLITE_OK) return status(c, handle->owner->db, rc, error);
    return failure(error, SQLITE_ERROR, "Invalid blob range");
  }
  uint8_t *bytes = wit_alloc(c, length ? length : 1);
  if (!bytes) return false;
  int rc = sqlite3_blob_read(handle->blob, bytes, (int)length, (int)offset);
  if (!status(c, handle->owner->db, rc, error)) return false;
  *out = (wit_bytes){bytes, length};
  return true;
}

static bool sql_blob_handle_write(wit_call *c, sql_blob_handle *handle, uint32_t offset, wit_bytes data,
                                  sql_error *error) {
  if (!opened(handle, error)) return false;
  if (offset > INT_MAX || data.size > INT_MAX - offset)
    return failure(error, SQLITE_ERROR, "Invalid blob range");
  const uint8_t empty = 0;
  int rc = sqlite3_blob_write(handle->blob, data.size ? data.data : &empty, (int)data.size, (int)offset);
  return status(c, handle->owner->db, rc, error);
}
