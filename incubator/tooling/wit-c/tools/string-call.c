#include "wit-command.h"

#include <stdlib.h>
#include <string.h>

// Compares a byte sequence at a given offset without interpreting NUL or high bytes.
static bool matches(const uint8_t *data, size_t size, uint32_t offset, const uint8_t *part, size_t count) {
  if (!data || !part) abort();
  return offset <= size && count <= size - offset && (!count || !memcmp(data + offset, part, count));
}

// Returns a borrowed pointer inside the argument or injects a malformed result.
// Its name also matches a local variable inside the generated callback.
static const char *out(const char *value) {
  if (!strcmp(value, "stop")) abort();
  if (!strcmp(value, "missing")) return NULL;
  if (!strcmp(value, "malformed")) return "\xed\xa0\x80";
  const char *slash = strrchr(value, '/');
  return slash ? slash + 1 : value;
}

// Uses a default for absent input and still returns NULL for a missing name.
static const char *optional_name(const char *value) {
  return value ? out(value) : "default";
}

// A library can expose both a function and a function-like macro of the same name.
#define out(value) "macro"
#include "path.h"

static uint32_t path_length(wit_call *c, wit_string v) {
  (void)c;
  return (uint32_t)v.size;
}

// Returns either a length-delimited string or arbitrary bytes through the error arm.
static bool path_piece(wit_call *c, uint8_t mode, wit_string *out, wit_bytes *error) {
  (void)c;
  static const uint8_t data[] = {0, 255, 128};
  switch (mode) {
    case 0: *out = (wit_string){"a\0b", 3}; return true;
    case 1: *error = (wit_bytes){data, sizeof data}; return false;
    case 2: *out = (wit_string){0}; return true;
    case 3: *error = (wit_bytes){0}; return false;
    case 4: *out = (wit_string){"a\0\x80", 3}; return true;
    case 5: *out = (wit_string){NULL, 1}; return true;
    case 6: *error = (wit_bytes){NULL, 1}; return false;
    default: abort();
  }
}

// Checks every four-byte scalar alignment after an ASCII prefix containing a NUL.
static bool check_text(void) {
  char data[29];
  char *p = data + 1;
  memset(p, 'x', 28);
  if (!wit_valid_text((wit_string){p, 28})) return false;
  for (size_t n = 1; n <= 24; ++n) {
    memset(p, 'x', n);
    p[0] = 0;
    memcpy(p + n, "\xf0\x9f\x8c\x80", 4);
    if (!wit_valid_text((wit_string){p, n + 4})) return false;
    if (wit_valid_text((wit_string){p, n + 3})) return false;
    p[n + 1] = 'A';
    if (wit_valid_text((wit_string){p, n + 4})) return false;
  }
  return true;
}

// Runs the mixed provider through the ordinary command host.
int main(int argc, char **argv) {
  if (!check_text()) return 2;
  const wit_provider provider = {&path_interface, NULL};
  return wit_command(argc, argv, &provider, 1);
}
