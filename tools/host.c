#include "wit-command.h"

extern const wit_interface sql_interface;

// Runs a trusted WASI command with the selected native bindings.
int main(int argc, char **argv) {
  const wit_provider providers[] = {{&sql_interface, NULL}};
  return wit_command(argc, argv, providers, sizeof providers / sizeof providers[0]);
}
