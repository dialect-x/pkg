// Calls boolean exports after closing the input descriptor and releasing the linker.
#define _POSIX_C_SOURCE 200809L
#include "../native/dx-mapped-file.h"
#include <fcntl.h>
#include <stdio.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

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
  int fd = open(path, O_RDONLY);
  struct stat info;
  if (fd < 0) return false;
  size_t n = fstat(fd, &info) == 0 && info.st_size > 0 ? (size_t)info.st_size : 0;
  void *bytes = n ? mmap(NULL, n, PROT_READ, MAP_PRIVATE, fd, 0) : MAP_FAILED;
  close(fd);
  if (bytes == MAP_FAILED) return false;
  bool ok = success(wasmtime_module_new(engine, bytes, n, module), NULL);
  munmap(bytes, n);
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

int main(int argc, char **argv) {
  if (argc < 4) return 2;
  int fd = open(argv[2], O_RDONLY);
  if (fd < 0) {
    perror(argv[2]);
    return 1;
  }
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
  bool ok = success(dx_mapped_file_link(linker, fd), NULL);
  close(fd);
  if (ok) ok = load(engine, argv[1], &module);
  if (ok) {
    wasm_trap_t *trap = NULL;
    wasmtime_error_t *error = wasmtime_linker_instantiate(linker, context, module, &instance, &trap);
    ok = success(error, trap);
  }
  wasmtime_linker_delete(linker);
  for (int i = 3; ok && i < argc; ++i) {
    ok = check(context, &instance, argv[i]);
    printf("%s %s\n", ok ? "ok" : "FAIL", argv[i]);
  }
  wasmtime_store_delete(store);
  if (module) wasmtime_module_delete(module);
  wasm_engine_delete(engine);
  return ok ? 0 : 1;
}
