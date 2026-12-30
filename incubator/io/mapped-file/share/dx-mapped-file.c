#define _POSIX_C_SOURCE 200809L
#include "dx-mapped-file.h"
#include <errno.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>

typedef struct {
  uint8_t *bytes;
  int64_t size;
} mapping;

static void release(void *state) {
  mapping *file = state;
  if (file->size) munmap(file->bytes, (size_t)file->size);
  free(file);
}

static wasm_trap_t *invalid(void) {
  const char *message = "Invalid mapped file request";
  return wasmtime_trap_new(message, strlen(message));
}

static wasm_trap_t *request(void *state, wasmtime_caller_t *caller,
    const wasmtime_val_t *args, size_t nargs, wasmtime_val_t *out, size_t nresults) {
  (void)nargs;
  (void)nresults;
  const mapping *file = state;
  int32_t op = args[0].of.i32, byte = args[3].of.i32;
  int64_t start = args[1].of.i64, end = args[2].of.i64;
  if (start < 0 || start > end || end > file->size) return invalid();
  size_t count = (size_t)(end - start);
  out->kind = WASMTIME_I64;
  switch (op) {
    case 0:
      out->of.i64 = file->size;
      return NULL;
    case 1: {
      if (byte < 0 || byte > 255) return invalid();
      const uint8_t *p = count ? memchr(file->bytes + start, byte, count) : NULL;
      out->of.i64 = p ? p - file->bytes : -1;
      return NULL;
    }
    case 2: {
      const char *name = "dx_mapped_file_page";
      wasmtime_extern_t item;
      if (count > 65536 || !wasmtime_caller_export_get(caller, name, strlen(name), &item))
        return invalid();
      wasmtime_context_t *context = wasmtime_caller_context(caller);
      bool ok = item.kind == WASMTIME_EXTERN_MEMORY &&
        count <= wasmtime_memory_data_size(context, &item.of.memory);
      if (ok && count)
        memcpy(wasmtime_memory_data(context, &item.of.memory), file->bytes + start, count);
      wasmtime_extern_delete(&item);
      if (!ok) return invalid();
      out->of.i64 = (int64_t)count;
      return NULL;
    }
    default:
      return invalid();
  }
}

wasmtime_error_t *dx_mapped_file_link(wasmtime_linker_t *linker, int fd) {
  struct stat info;
  if (fstat(fd, &info) < 0) return wasmtime_error_new(strerror(errno));
  if (!S_ISREG(info.st_mode)) return wasmtime_error_new("Expected a regular file");
  if (info.st_size < 0 || (uintmax_t)info.st_size > PTRDIFF_MAX)
    return wasmtime_error_new("File is too large to map");
  mapping *file = calloc(1, sizeof(*file));
  if (!file) return wasmtime_error_new("Cannot allocate a mapped file");
  file->size = info.st_size;
  if (file->size) {
    file->bytes = mmap(NULL, (size_t)file->size, PROT_READ, MAP_PRIVATE, fd, 0);
    if (file->bytes == MAP_FAILED) {
      int code = errno;
      free(file);
      return wasmtime_error_new(strerror(code));
    }
  }
  wasm_valtype_t *inputs[] = {wasm_valtype_new_i32(), wasm_valtype_new_i64(),
    wasm_valtype_new_i64(), wasm_valtype_new_i32()};
  wasm_valtype_t *result = wasm_valtype_new_i64();
  wasm_valtype_vec_t params, results;
  wasm_valtype_vec_new(&params, 4, inputs);
  wasm_valtype_vec_new(&results, 1, &result);
  wasm_functype_t *type = wasm_functype_new(&params, &results);
  const char *module = "dx_mapped_file_v1", *name = "request";
  wasmtime_error_t *error = wasmtime_linker_define_func(linker,
    module, strlen(module), name, strlen(name), type, request, file, release);
  wasm_functype_delete(type);
  return error;
}
