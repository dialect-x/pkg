#include "wit-command.h"

#ifdef HOST_SQLITE
extern const wit_interface sql_interface;
#endif
#ifdef HOST_MMAP
extern const wit_interface mm_interface;
#endif

// Runs a trusted WASI command with the selected native bindings.
int main(int argc, char **argv) {
  const wit_provider providers[] = {
#ifdef HOST_SQLITE
    {&sql_interface, NULL},
#endif
#ifdef HOST_MMAP
    {&mm_interface, NULL},
#endif
  };
  return wit_command(argc, argv, providers, sizeof providers / sizeof providers[0]);
}
