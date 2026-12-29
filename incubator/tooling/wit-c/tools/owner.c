#include "wit-binding.h"

#include <assert.h>
#include <stdlib.h>

// Each rejected registration must leave the same linker available for the valid one.
static void reject(wit_host *host, wasmtime_component_linker_t *linker, const wit_interface *api) {
  wasmtime_error_t *error = wit_host_add(host, linker, api, NULL);
  assert(error);
  wasmtime_error_delete(error);
}

int main(void) {
  wasm_config_t *config = wasm_config_new();
  wasmtime_config_wasm_component_model_set(config, true);
  wasm_engine_t *engine = wasm_engine_new_with_config(config);
  wasmtime_component_linker_t *linker = wasmtime_component_linker_new(engine);
  wit_host *host = wit_host_new();

  const wit_resource file = {.name = "file", .drop = free};
  const wit_interface owner = {.name = "demo:fs/store@1.0.0", .resources = &file, .nresources = 1};
  const wit_interface other = owner;
  wit_resource use = {.name = file.name, .owner = &owner, .owner_name = owner.name};
  const wit_interface reader = {.name = "demo:fs/reader@1.0.0", .resources = &use, .nresources = 1};
  reject(host, linker, &reader);
  assert(!wit_host_add(host, linker, &owner, NULL));

  use.owner = &other;
  reject(host, linker, &reader);
  use.owner = &owner;
  use.owner_name = "demo:fs/store@1.0.1";
  reject(host, linker, &reader);
  use.owner_name = owner.name;
  use.name = "directory";
  reject(host, linker, &reader);
  use.name = file.name;
  assert(!wit_host_add(host, linker, &reader, NULL));

  wasmtime_component_linker_delete(linker);
  wasm_engine_delete(engine);
  wit_host_delete(host);
  return 0;
}
