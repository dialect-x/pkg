#ifndef DX_WIT_COMMAND_H
#define DX_WIT_COMMAND_H

#include "wit.h"

// Associates a generated interface with its application-owned context.
typedef struct {
  const wit_interface *interface;
  void *data;
} wit_provider;

// Runs a trusted WASI 0.2 command from argv[1] with the remaining arguments.
// Provides standard I/O and exactly the native interfaces supplied by the caller.
int wit_command(int argc, char **argv, const wit_provider *providers, size_t count);

#endif
