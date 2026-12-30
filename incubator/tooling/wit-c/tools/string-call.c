#include "wit-command.h"

#include <limits.h>
#include <stdlib.h>
#include <string.h>

// Reuses one allocation and poisons its contents on every release.
static char buffer[6];
static bool pending;
static uint32_t release_count;

static char *render(uint8_t mode) {
  if (mode > 3 || pending) abort();
  if (mode == 2) return NULL;
  pending = true;
  if (mode == 0) memcpy(buffer, "caf\xc3\xa9", sizeof buffer);
  else if (mode == 1) buffer[0] = '\0';
  else {
    buffer[0] = (char)0xff;
    buffer[1] = '\0';
  }
  return buffer;
}

// Both fields must be copied before the same storage is released.
static char *mirror(uint8_t mode, const char **alias) {
  char *s = render(mode);
  *alias = s;
  return s;
}

// Uses a name that the generated callback also uses for its first argument.
static void a0(char *s) {
  if (!pending || s != buffer) abort();
  memset(buffer, '!', sizeof buffer - 1);
  pending = false;
  ++release_count;
}

static uint32_t releases(void) { return release_count; }

struct path_token { int id; };
static struct path_token live = {101}, failed = {202};
static uint32_t dropped;

// Supplies a provisional handle on one error and leaves the other error slot untouched.
static int make_token(int mode, struct path_token **out) {
  if (*out) abort();
  switch (mode) {
    case 1: *out = &live; return 7;
    case 2: *out = &failed; return -23;
    case 3: return -24;
    case 4: return 7;
    default: abort();
  }
}

// Leaves the name unset on error to detect reading any sibling before the status check.
static int locate(int mode, const char **name, struct path_token **token, uint32_t *code) {
  if (*name || *token || *code) abort();
  switch (mode) {
    case 1: *name = "first"; *token = &live; *code = 17; return 7;
    case 2: *token = &failed; return -23;
    case 3: *name = "none"; *code = 91; return 7;
    case 4: *token = &failed; return 7;
    default: abort();
  }
}

// Reuses the released slots for two new handles with distinct values.
static struct path_token *create_token(int id) {
  if (!id) return NULL;
  if (id == live.id) return &live;
  if (id == failed.id) return &failed;
  abort();
}

static int token_id(struct path_token *value) { return value->id; }
static uint32_t drop_count(void) { return dropped; }

// Compares a byte sequence at a given offset without interpreting NUL or high bytes.
static bool matches(const uint8_t *data, int length, uint32_t offset, const void *part, size_t count) {
  if (!data || !part || length < 0) abort();
  size_t size = (size_t)length;
  return offset <= size && count <= size - offset && (!count || !memcmp(data + offset, part, count));
}

// Writes into the caller's zeroed buffer with scalar outputs on either side of it.
static int pad(const uint8_t *data, size_t n, int32_t *tag, uint8_t *dest, size_t size,
               uint32_t *used, uint8_t byte) {
  if (!dest || size > 4) abort();
  if (n > size) return -7;
  *tag = -2;
  *used = (uint32_t)n;
  if (n) memcpy(dest, data, n);
  if (n < size) dest[n] = byte;
  return 1;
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

// Only a return value of one promises a name.
static int lookup_name(const char *value, const char **name) {
  if (!strcmp(value, "absent")) return -7;
  if (!*value) return 0;
  if (strcmp(value, "unwritten")) *name = out(value);
  return 1;
}

// Both outputs borrow the input until the generated wrapper copies them.
static void parts(const char **path, const char *value, const char **name) {
  *path = strcmp(value, "absent") ? value : NULL;
  if (strcmp(value, "untouched")) *name = out(value);
}

// Requires immediate cleanup of the failed output and a later drop of the surviving handle.
static int release_token(struct path_token *value) {
  static struct path_token *const expected[] = {&failed, &live, &live, &failed, &failed, &live};
  if (dropped >= sizeof expected / sizeof *expected || value != expected[dropped]) abort();
  ++dropped;
  return -1;
}

// A library can expose both a function and a function-like macro of the same name.
#define out(value) "macro"
#define release_token(value) abort()
#include "path.h"

static uint32_t path_length(wit_call *c, wit_string v) {
  (void)c;
  return (uint32_t)v.size;
}

// Keeps exact fits, empty requests and spilled buffers live at the same time.
static bool check_storage(wit_call *c) {
  const size_t sizes[] = {255, 0, 1024, 1, 127, 128, 128, 1};
  enum { count = sizeof sizes / sizeof sizes[0] };
  unsigned char *p[count];
  for (size_t i = 0; i < count; ++i) {
    p[i] = wit_alloc_bytes(c, sizes[i]);
    if (!p[i]) return false;
    memset(p[i], (int)(i + 1), sizes[i] ? sizes[i] : 1);
  }
  for (size_t i = 0; i < count; ++i)
    for (size_t j = 0; j < (sizes[i] ? sizes[i] : 1); ++j)
      if (p[i][j] != i + 1) return false;
  return true;
}

// Returns either a length-delimited string or arbitrary bytes through the error arm.
static bool path_piece(wit_call *c, uint8_t mode, wit_string *out, wit_bytes *error) {
  static const uint8_t data[] = {0, 255, 128};
  switch (mode) {
    case 0: *out = (wit_string){"a\0b", 3}; return true;
    case 1: *error = (wit_bytes){data, sizeof data}; return false;
    case 2: *out = (wit_string){0}; return true;
    case 3: *error = (wit_bytes){0}; return false;
    case 4: {
      static const char invalid[] = "\xc3\xa9\0abcdefghi\x80jklmnop";
      *out = (wit_string){invalid, sizeof invalid - 1};
      return true;
    }
    case 5: *out = (wit_string){NULL, 1}; return true;
    case 6: *error = (wit_bytes){NULL, 1}; return false;
    case 7: {
      // The generated reader must reject this length before allocating or accessing any data.
      wit_val args[] = {
        {.kind = WASMTIME_COMPONENT_LIST, .of.list.size = (size_t)INT_MAX + 1},
        {.kind = WASMTIME_COMPONENT_U32}, {.kind = WASMTIME_COMPONENT_LIST}
      };
      (void)wcb_call_path_matches(c, args);
      *out = (wit_string){0};
      return true;
    }
    case 8:
      *out = wit_copy(c, wit_text(check_storage(c) ? "stored" : "overlap"));
      return true;
    case 9: {
      // The invalid name must release the new token before the host tears down the store.
      wit_val args[] = {wit_write_s32(4)};
      wit_val value = wcb_call_path_locate(c, args);
      if (wit_valid(c) || dropped != 1) abort();
      wasmtime_component_val_delete(&value);
      *out = (wit_string){0};
      return true;
    }
    default: abort();
  }
}

// Checks UTF-8 alignment, scalar boundaries and truncated input.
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
  // Check a second run after adjacent scalars, including the boundaries of each restricted range.
  static const char valid[] =
    "\xc2\x80\xdf\xbf\xe0\xa0\x80\xed\x9f\xbf\xf0\x90\x80\x80\xf4\x8f\xbf\xbf"
    "\0abcdefghijklmnop\xe2\x82\xac";
  if (!wit_valid_text((wit_string){valid, sizeof valid - 1})) return false;
  static const char *const invalid[] = {
    "\xc3\xa9\x80", "\xc1\xbf", "\xe0\x9f\xbf", "\xed\xa0\x80", "\xf0\x8f\xbf\xbf", "\xf4\x90\x80\x80",
    "\xf5\x80\x80\x80", "\xc2", "\xe0\xa0", "\xf0\x90\x80", "\xe1\x80!", "\xf1\x80\x80!"
  };
  for (size_t i = 0; i < sizeof invalid / sizeof *invalid; ++i) {
    if (wit_valid_text(wit_text(invalid[i]))) return false;
  }
  return true;
}

// Runs the mixed provider through the ordinary command host.
int main(int argc, char **argv) {
  if (!check_text()) return 2;
  const wit_provider provider = {&path_interface, NULL};
  int rc = wit_command(argc, argv, &provider, 1);
  return pending ? 2 : rc;
}
