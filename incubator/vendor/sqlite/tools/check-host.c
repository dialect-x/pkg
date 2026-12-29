// Runs named boolean exports from a trusted test module against one in-memory database.
#include "../native/dx-sqlite.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static bool success(wasmtime_error_t *error, wasm_trap_t *trap) {
  wasm_name_t message;
  if (error) {
    wasmtime_error_message(error, &message);
    wasmtime_error_delete(error);
  } else if (trap) {
    wasm_trap_message(trap, &message);
    wasm_trap_delete(trap);
  } else return true;
  fwrite(message.data, 1, message.size, stderr);
  fputc('\n', stderr);
  wasm_name_delete(&message);
  return false;
}

static bool load(wasm_engine_t *engine, const char *path, wasmtime_module_t **module) {
  FILE *file = fopen(path, "rb");
  if (!file) {
    perror(path);
    return false;
  }
  long size = fseek(file, 0, SEEK_END) == 0 ? ftell(file) : -1;
  rewind(file);
  uint8_t *bytes = size > 0 ? malloc((size_t)size) : NULL;
  bool ok = bytes && fread(bytes, 1, (size_t)size, file) == (size_t)size;
  fclose(file);
  if (ok) ok = success(wasmtime_module_new(engine, bytes, (size_t)size, module), NULL);
  free(bytes);
  return ok;
}

static bool check(wasmtime_context_t *context, wasmtime_instance_t *instance, const char *name) {
  wasmtime_extern_t item;
  if (!wasmtime_instance_export_get(context, instance, name, strlen(name), &item)) return false;
  bool ok = false;
  if (item.kind == WASMTIME_EXTERN_FUNC) {
    wasmtime_val_t value;
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_func_call(context, &item.of.func, NULL, 0, &value, 1, &trap);
    ok = success(error, trap) && value.kind == WASMTIME_I32 && value.of.i32 == 1;
  }
  wasmtime_extern_delete(&item);
  return ok;
}

// Rejects the implicit commit after SQLite has delivered the first RETURNING row.
static int veto_commit(void *arg) {
  (void)arg;
  return 1;
}

int main(int argc, char **argv) {
  if (argc < 3) return 2;
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_linker_t *linker = wasmtime_linker_new(engine);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_module_t *module = NULL;
  wasmtime_instance_t instance;
  dx_sqlite db = {0};
  bool ok = sqlite3_open(":memory:", &db.connection) == SQLITE_OK &&
    success(dx_sqlite_link(linker, &db), NULL) && load(engine, argv[1], &module);
  if (ok) {
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_linker_instantiate(linker, context, module, &instance, &trap);
    ok = success(error, trap);
  }
  printf("SQLite %s\n", sqlite3_libversion());
  for (int i = 2; ok && i < argc; ++i) {
    bool veto = strcmp(argv[i], "veto") == 0;
    if (veto) {
      ok = sqlite3_exec(db.connection, "CREATE TABLE denied(x)", NULL, NULL, NULL) == SQLITE_OK;
      sqlite3_commit_hook(db.connection, veto_commit, NULL);
    }
    ok = ok && check(context, &instance, argv[i]) && !db.statement &&
      !sqlite3_next_stmt(db.connection, NULL) && sqlite3_get_autocommit(db.connection);
    if (veto) sqlite3_commit_hook(db.connection, NULL, NULL);
    printf("%s %s\n", ok ? "ok" : "FAIL", argv[i]);
  }
  wasmtime_store_delete(store);
  wasmtime_linker_delete(linker);
  if (module) wasmtime_module_delete(module);
  wasm_engine_delete(engine);
  dx_sqlite_finish(&db);
  if (sqlite3_close(db.connection) != SQLITE_OK) ok = false;
  return ok ? 0 : 1;
}
