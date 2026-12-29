#include "wit-command.h"
#include "env.h"
#include "err.h"
#include "stream.h"
#include "out.h"
#include "diag.h"

#include <string.h>

extern const wit_interface mm_interface;

struct err_error {
  unsigned drops;
};

// The example asks for one stream and stops after the first failed write.
struct stream_output_stream {
  char bytes[64];
  size_t size, capacity;
  unsigned writes, drops;
  err_error error;
};

static env_list_string env_get_arguments(wit_call *c) {
  return *(env_list_string *)wit_data(c);
}

static out_output_stream *out_get_stdout(wit_call *c) { return wit_data(c); }
static diag_output_stream *diag_get_stderr(wit_call *c) { return wit_data(c); }

static void err_drop_error(err_error *e) { ++e->drops; }
static void stream_drop_output_stream(stream_output_stream *s) { ++s->drops; }

static bool stream_output_stream_blocking_write_and_flush(wit_call *c, stream_output_stream *s,
                                                          wit_bytes bytes, stream_stream_error *error) {
  (void)c;
  ++s->writes;
  if (!s->capacity) {
    error->tag = stream_stream_error_closed;
    return false;
  }
  if (bytes.size > s->capacity - s->size) {
    error->tag = stream_stream_error_last_operation_failed;
    error->of.f_last_operation_failed = &s->error;
    return false;
  }
  if (bytes.size) memcpy(s->bytes + s->size, bytes.data, bytes.size);
  s->size += bytes.size;
  return true;
}

static bool capture(const char *component, const char *path, size_t capacity,
                    int status, const char *expected, unsigned errors) {
  wit_string args[] = {wit_text("first-line"), wit_text(path ? path : "")};
  env_list_string argv = {args, path ? 2 : 1};
  stream_output_stream out = {.capacity = capacity}, diag = {.capacity = capacity};
  const wit_provider providers[] = {
    {&mm_interface, NULL}, {&env_interface, &argv}, {&err_interface, NULL},
    {&stream_interface, NULL}, {&out_interface, &out}, {&diag_interface, &diag}
  };
  int actual = wit_run(component, NULL, providers, sizeof providers / sizeof providers[0]);
  const stream_output_stream *used = path ? &out : &diag, *unused = path ? &diag : &out;
  return actual == status && used->size == strlen(expected) && !memcmp(used->bytes, expected, used->size)
    && used->writes == 1 && used->drops == 1 && used->error.drops == errors
    && !unused->writes && !unused->drops && !unused->error.drops;
}

// Checks an unchanged first-line command against in-memory WASI output streams.
int main(int argc, char **argv) {
  if (argc != 3) return 2;
  return !(capture(argv[1], argv[2], 64, 0, "9\n", 0)
    && capture(argv[1], NULL, 64, 1, "Usage: first-line FILE [DELIMITER]\n", 0)
    && capture(argv[1], argv[2], 0, 1, "", 0)
    && capture(argv[1], argv[2], 1, 1, "", 1));
}
