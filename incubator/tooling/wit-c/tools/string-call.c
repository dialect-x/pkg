#include "wit-command.h"

#include <stdlib.h>
#include <string.h>

// Returns a borrowed pointer inside the argument or injects a malformed result.
// Its name also matches a local variable inside the generated callback.
static const char *out(const char *value) {
  if (!strcmp(value, "stop")) abort();
  if (!strcmp(value, "missing")) return NULL;
  if (!strcmp(value, "malformed")) return "\xed\xa0\x80";
  const char *slash = strrchr(value, '/');
  return slash ? slash + 1 : value;
}

// A library can expose both a function and a function-like macro of the same name.
#define out(value) "macro"
#include "path.h"

static uint32_t path_length(wit_call *c, wit_string v) {
  (void)c;
  return (uint32_t)v.size;
}

// Runs the mixed provider through the ordinary command host.
int main(int argc, char **argv) {
  const wit_provider provider = {&path_interface, NULL};
  return wit_command(argc, argv, &provider, 1);
}
