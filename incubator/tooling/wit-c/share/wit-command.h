#ifndef DX_WIT_COMMAND_H
#define DX_WIT_COMMAND_H

#include "wit.h"
#include <wasi.h>

// Associates a generated interface with its application-owned context.
// Place resource owners before interfaces that import their handles.
typedef struct {
  const wit_interface *interface;
  void *data;
} wit_provider;

// Runs a trusted wasi:cli/run command from a component file.
// Takes ownership of the WASI configuration, or links only the supplied providers if it is NULL.
int wit_run(const char *path, wasi_config_t *wasi, const wit_provider *providers, size_t count);

// Runs a trusted WASI 0.2 command from argv[1] with the remaining arguments.
// Provides standard I/O and exactly the native interfaces supplied by the caller.
int wit_command(int argc, char **argv, const wit_provider *providers, size_t count);

#endif
