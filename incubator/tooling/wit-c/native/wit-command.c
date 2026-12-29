#include "wit-command.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int report(wasmtime_error_t *error) {
  int status = 1;
  if (!wasmtime_error_exit_status(error, &status)) {
    wasm_name_t message;
    wasmtime_error_message(error, &message);
    fwrite(message.data, 1, message.size, stderr);
    fputc('\n', stderr);
    wasm_name_delete(&message);
  }
  wasmtime_error_delete(error);
  return status;
}

static wasmtime_error_t *load(wasm_engine_t *engine, const char *path, wasmtime_component_t **out) {
  FILE *file = fopen(path, "rb");
  if (!file) return wasmtime_error_new("Cannot open component");
  long size = fseek(file, 0, SEEK_END) == 0 ? ftell(file) : -1;
  rewind(file);
  uint8_t *bytes = size > 0 ? malloc((size_t)size) : NULL;
  bool read = bytes && fread(bytes, 1, (size_t)size, file) == (size_t)size;
  fclose(file);
  wasmtime_error_t *error = read
    ? wasmtime_component_new(engine, bytes, (size_t)size, out)
    : wasmtime_error_new("Cannot read component");
  free(bytes);
  return error;
}

static wasmtime_component_export_index_t *entry(wasm_engine_t *engine, wasmtime_component_t *component) {
  const char prefix[] = "wasi:cli/run@0.2.";
  wasmtime_component_type_t *type = wasmtime_component_type(component);
  size_t n = wasmtime_component_type_export_count(type, engine);
  wasmtime_component_export_index_t *index = NULL;
  for (size_t i = 0; !index && i < n; ++i) {
    const char *name;
    size_t length;
    wasmtime_component_item_t item;
    if (!wasmtime_component_type_export_nth(type, engine, i, &name, &length, &item)) continue;
    if (item.kind == WASMTIME_COMPONENT_ITEM_COMPONENT_INSTANCE && length >= sizeof prefix &&
        !memcmp(name, prefix, sizeof prefix - 1)) {
      wasmtime_component_export_index_t *group =
        wasmtime_component_get_export_index(component, NULL, name, length);
      if (group) {
        index = wasmtime_component_get_export_index(component, group, "run", 3);
        wasmtime_component_export_index_delete(group);
      }
    }
    wasmtime_component_item_delete(&item);
  }
  wasmtime_component_type_delete(type);
  return index;
}

static int run(wasm_engine_t *engine, wasmtime_context_t *context, wasmtime_component_linker_t *linker,
               wasmtime_component_t *component) {
  wasmtime_component_export_index_t *index = entry(engine, component);
  if (!index) {
    fputs("Expected a wasi:cli/run@0.2.x command\n", stderr);
    return 1;
  }
  wasmtime_component_instance_t instance;
  wasmtime_error_t *error = wasmtime_component_linker_instantiate(linker, context, component, &instance);
  wasmtime_component_func_t start;
  bool found = !error && wasmtime_component_instance_get_func(&instance, context, index, &start);
  wasmtime_component_export_index_delete(index);
  if (error) return report(error);
  if (!found) {
    fputs("Expected the WASI run function\n", stderr);
    return 1;
  }
  wasmtime_component_val_t result = {0};
  error = wasmtime_component_func_call(&start, context, NULL, 0, &result, 1);
  if (error) return report(error);
  bool ok = result.kind == WASMTIME_COMPONENT_RESULT && result.of.result.is_ok && !result.of.result.val;
  wasmtime_component_val_delete(&result);
  return ok ? 0 : 1;
}

int wit_command(int argc, char **argv, const wit_provider *providers, size_t count) {
  if (argc < 2) {
    fputs("Expected COMPONENT.wasm [ARG ...]\n", stderr);
    return 2;
  }
  wasi_config_t *wasi = wasi_config_new();
  if (!wasi_config_set_argv(wasi, (size_t)argc - 1, (const char **)(argv + 1))) {
    fputs("Expected UTF-8 arguments\n", stderr);
    wasi_config_delete(wasi);
    return 2;
  }
  wasi_config_inherit_stdin(wasi);
  wasi_config_inherit_stdout(wasi);
  wasi_config_inherit_stderr(wasi);
  return wit_run(argv[1], wasi, providers, count);
}

int wit_run(const char *path, wasi_config_t *wasi, const wit_provider *providers, size_t count) {
  bool with_wasi = wasi != NULL;
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_gc_set(config, true);
  wasmtime_config_wasm_function_references_set(config, true);
  wasmtime_config_wasm_tail_call_set(config, true);
  wasmtime_config_wasm_component_model_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_store_t *store = wasmtime_store_new(engine, NULL, NULL);
  wasmtime_context_t *context = wasmtime_store_context(store);
  wasmtime_component_linker_t *linker = wasmtime_component_linker_new(engine);
  wasmtime_component_t *component = NULL;
  wit_host *host = wit_host_new();
  wasmtime_error_t *error = with_wasi ? wasmtime_context_set_wasi(context, wasi) : NULL;
  if (!error && !host) error = wasmtime_error_new("Cannot allocate WIT host");
  if (!error) error = load(engine, path, &component);
  if (!error && with_wasi) error = wasmtime_component_linker_add_wasip2(linker);
  for (size_t i = 0; !error && i < count; ++i)
    error = wit_host_add(host, linker, providers[i].interface, providers[i].data);
  int status = error ? report(error) : run(engine, context, linker, component);
  wasmtime_component_linker_delete(linker);
  wasmtime_store_delete(store);
  if (component) wasmtime_component_delete(component);
  wasm_engine_delete(engine);
  wit_host_delete(host);
  return status;
}
