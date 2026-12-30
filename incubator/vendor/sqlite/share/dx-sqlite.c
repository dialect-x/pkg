#include "dx-sqlite.h"

#include <limits.h>
#include <stdint.h>
#include <string.h>

enum { PREPARE, BIND, STEP, READ, FINISH, EXECUTE };
enum { EMPTY = -1, TRAILING = -2, NUL_BYTE = -3, BUSY = -4 };

// The guest uses little-endian memory even on a big-endian host.
static void word(uint8_t *p, uint32_t n) {
  for (int i = 0; i < 4; ++i) p[i] = (uint8_t)(n >> (8 * i));
}

int dx_sqlite_finish(dx_sqlite *db) {
  sqlite3_stmt *stmt = db->statement;
  db->statement = NULL;
  return sqlite3_finalize(stmt);
}

static int prepare(dx_sqlite *db, uint8_t *p, int n) {
  if (db->statement) return BUSY;
  if (memchr(p, 0, (size_t)n)) return NUL_BYTE;
  const char *sql = (const char *)p;
  const char *tail;
  int rc = sqlite3_prepare_v2(db->connection, sql, n, &db->statement, &tail);
  if (rc != SQLITE_OK) return rc;
  if (!db->statement) return EMPTY;
  while (tail < sql + n && (*tail == ' ' || (*tail >= '\t' && *tail <= '\r'))) ++tail;
  if (tail != sql + n) {
    dx_sqlite_finish(db);
    return TRAILING;
  }
  word(p, (uint32_t)sqlite3_bind_parameter_count(db->statement));
  return SQLITE_OK;
}

static int bind_value(sqlite3_stmt *stmt, int slot, int kind, const uint8_t *p, int n) {
  switch (kind) {
    case SQLITE_INTEGER:
    case SQLITE_FLOAT: {
      if (n != 8) return SQLITE_MISMATCH;
      uint64_t bits = 0;
      for (int i = 0; i < 8; ++i) bits |= (uint64_t)p[i] << (8 * i);
      if (kind == SQLITE_INTEGER) {
        sqlite3_int64 value;
        memcpy(&value, &bits, 8);
        return sqlite3_bind_int64(stmt, slot, value);
      }
      double value;
      memcpy(&value, &bits, 8);
      return sqlite3_bind_double(stmt, slot, value);
    }
    case SQLITE_TEXT:
      return sqlite3_bind_text(stmt, slot, (const char *)p, n, SQLITE_TRANSIENT);
    case SQLITE_BLOB:
      return sqlite3_bind_blob(stmt, slot, p, n, SQLITE_TRANSIENT);
    case SQLITE_NULL:
      return sqlite3_bind_null(stmt, slot);
    default:
      return SQLITE_MISMATCH;
  }
}

// A negative size asks the guest to grow its memory and repeat the same read.
static int read_column(sqlite3_stmt *stmt, int index, int name, uint8_t *p, size_t capacity) {
  int count = name ? sqlite3_column_count(stmt) : sqlite3_data_count(stmt);
  if (index < 0 || index >= count) return SQLITE_RANGE;
  int kind = name ? SQLITE_TEXT : sqlite3_column_type(stmt, index);
  word(p, (uint32_t)kind);
  if (kind == SQLITE_NULL) return SQLITE_OK;
  if (kind == SQLITE_INTEGER || kind == SQLITE_FLOAT) {
    uint64_t bits;
    if (kind == SQLITE_INTEGER) {
      bits = (uint64_t)sqlite3_column_int64(stmt, index);
    } else {
      double value = sqlite3_column_double(stmt, index);
      memcpy(&bits, &value, 8);
    }
    word(p + 8, (uint32_t)bits);
    word(p + 12, (uint32_t)(bits >> 32));
    return SQLITE_OK;
  }
  const void *data;
  size_t size;
  if (name) {
    data = sqlite3_column_name(stmt, index);
    if (!data) return SQLITE_NOMEM;
    size = strlen(data);
  } else {
    if (kind == SQLITE_BLOB) data = sqlite3_column_blob(stmt, index);
    else data = sqlite3_column_text(stmt, index);
    // SQLite uses a null pointer for a zero-length blob.
    if (!data && (kind != SQLITE_BLOB || sqlite3_errcode(sqlite3_db_handle(stmt)) == SQLITE_NOMEM))
      return SQLITE_NOMEM;
    size = (size_t)sqlite3_column_bytes(stmt, index);
  }
  if (size > INT_MAX - 8) return SQLITE_TOOBIG;
  if (size + 8 > capacity) return -(int)(size + 8);
  word(p + 4, (uint32_t)size);
  if (size) memcpy(p + 8, data, size);
  return SQLITE_OK;
}

static int dispatch(dx_sqlite *db, uint8_t *p, size_t capacity, int op, int a, int b, int c) {
  if (op == PREPARE)
    return a < 0 || (size_t)a > capacity ? SQLITE_RANGE : prepare(db, p, a);
  sqlite3_stmt *stmt = db->statement;
  if (!stmt) return SQLITE_MISUSE;
  switch (op) {
    case BIND:
      return c < 0 || (size_t)c > capacity ? SQLITE_RANGE : bind_value(stmt, a, b, p, c);
    case STEP: {
      int rc = sqlite3_step(stmt);
      if (rc == SQLITE_ROW || rc == SQLITE_DONE) word(p, (uint32_t)sqlite3_column_count(stmt));
      return rc;
    }
    case READ:
      return read_column(stmt, a, b, p, capacity);
    case FINISH:
      return dx_sqlite_finish(db);
    case EXECUTE: {
      int rc;
      do {
        rc = sqlite3_step(stmt);
      } while (rc == SQLITE_ROW);
      if (rc != SQLITE_DONE) return rc;
      rc = sqlite3_reset(stmt);
      return rc == SQLITE_OK ? sqlite3_clear_bindings(stmt) : rc;
    }
    default:
      return SQLITE_MISUSE;
  }
}

static wasm_trap_t *request(void *state, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)nargs;
  (void)nresults;
  dx_sqlite *db = state;
  const char *name = "dx_sqlite_memory";
  wasmtime_extern_t item;
  if (!wasmtime_caller_export_get(caller, name, strlen(name), &item))
    return wasmtime_trap_new(name, strlen(name));
  wasmtime_context_t *context = wasmtime_caller_context(caller);
  size_t capacity = item.kind == WASMTIME_EXTERN_MEMORY
    ? wasmtime_memory_data_size(context, &item.of.memory) : 0;
  if (capacity < 16) {
    wasmtime_extern_delete(&item);
    return wasmtime_trap_new(name, strlen(name));
  }
  // No guest pointer survives this call, including across a grow-and-retry read.
  uint8_t *p = wasmtime_memory_data(context, &item.of.memory);
  int rc = dispatch(db, p, capacity, args[0].of.i32, args[1].of.i32,
    args[2].of.i32, args[3].of.i32);
  if (rc > 0 && rc != SQLITE_ROW && rc != SQLITE_DONE) {
    const char *message = sqlite3_errcode(db->connection) == rc
      ? sqlite3_errmsg(db->connection) : sqlite3_errstr(rc);
    size_t n = message ? strlen(message) : 0;
    if (n > capacity - 8) n = capacity - 8;
    word(p + 4, (uint32_t)n);
    if (n) memcpy(p + 8, message, n);
  }
  wasmtime_extern_delete(&item);
  out->kind = WASMTIME_I32;
  out->of.i32 = rc;
  return NULL;
}

wasmtime_error_t *dx_sqlite_link(wasmtime_linker_t *linker, dx_sqlite *db) {
  wasm_valtype_vec_t params, results;
  wasm_valtype_vec_new_uninitialized(&params, 4);
  for (size_t i = 0; i < params.size; ++i) params.data[i] = wasm_valtype_new_i32();
  wasm_valtype_t *result = wasm_valtype_new_i32();
  wasm_valtype_vec_new(&results, 1, &result);
  wasm_functype_t *type = wasm_functype_new(&params, &results);
  const char *module = "dx_sqlite_v1", *name = "request";
  wasmtime_error_t *error = wasmtime_linker_define_func(linker,
    module, strlen(module), name, strlen(name), type, request, db, NULL);
  wasm_functype_delete(type);
  return error;
}
