#include <stdbool.h>
#include <stdint.h>

#ifdef __wasm__
#include "provider.h"
#endif

// Tests a point against a half-open rectangle using wide endpoint arithmetic.
bool exports_dx_layout_geometry_contains(int32_t left, int32_t top, int32_t width, int32_t height,
                                         int32_t x, int32_t y) {
  return left <= x && (int64_t)x < (int64_t)left + width &&
         top <= y && (int64_t)y < (int64_t)top + height;
}

#ifndef __wasm__
#include "direct.h"
#include "wit-command.h"

int main(int argc, char **argv) {
  const wit_provider provider = {&exports_dx_layout_geometry_interface, NULL};
  return wit_command(argc, argv, &provider, 1);
}
#endif
