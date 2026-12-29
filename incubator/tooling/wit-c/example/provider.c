#include "wit-command.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

// Comes from the generated header included by environment.c.
extern const wit_interface env_interface;

typedef struct {
  uint32_t created, dropped;
  bool fail_batch;
} counts;

struct buf_snapshot {
  counts *stats;
  size_t size;
  uint8_t data[];
};

// Measures a borrowed snapshot without a callback context.
static uint64_t measure(struct buf_snapshot *value) {
  return value->size;
}

#include "buffer.h"
#include "archive.h"

static buf_feature buf_available(wit_call *call, buf_feature requested) {
  (void)call;
  return requested & (buf_feature_byte_ranges | buf_feature_labels);
}

static buf_image *buf_copy(wit_call *call, wit_bytes input) {
  buf_snapshot *s = input.size > SIZE_MAX - sizeof *s ? NULL : malloc(sizeof *s + input.size);
  if (!s) return NULL;
  s->stats = wit_data(call);
  s->stats->created++;
  s->size = input.size;
  if (s->size) memcpy(s->data, input.data, s->size);
  return s;
}

static buf_list_own_image buf_copy_many(wit_call *call, buf_list_borrow_image items) {
  buf_image **copies = wit_alloc(call, items.size * sizeof *copies);
  if (!copies) return (buf_list_own_image){0};
  for (size_t i = 0; i < items.size; ++i) {
    buf_image *s = items.data[i];
    copies[i] = buf_copy(call, (wit_bytes){s->data, s->size});
  }
  counts *stats = wit_data(call);
  if (stats->fail_batch) wit_fail(call, "Failed batch");
  return (buf_list_own_image){copies, items.size};
}

static arc_saved *arc_save(wit_call *call, arc_source *value) {
  return buf_copy(call, (wit_bytes){value->data, value->size});
}

static buf_snapshot *buf_new_snapshot(wit_call *call, wit_string text) {
  return buf_copy(call, (wit_bytes){(const uint8_t *)text.data, text.size});
}

static void buf_drop_snapshot(buf_snapshot *s) {
  s->stats->dropped++;
  free(s);
}

static wit_option_u8 buf_snapshot_at(wit_call *call, buf_snapshot *s, uint32_t i) {
  (void)call;
  if (i >= s->size) return (wit_option_u8){0};
  return (wit_option_u8){true, s->data[i]};
}

static buf_option_u32 buf_snapshot_find(wit_call *call, buf_snapshot *s, uint8_t value,
                                        buf_option_span within) {
  (void)call;
  size_t start = within.present ? within.value.f_start : 0;
  size_t size = within.present ? within.value.f_size : s->size;
  if (start > s->size || size > s->size - start || !size) return (buf_option_u32){0};
  const uint8_t *hit = memchr(s->data + start, value, size);
  return (buf_option_u32){hit != NULL, hit ? (uint32_t)(hit - s->data) : 0};
}

static bool buf_snapshot_read(wit_call *call, buf_snapshot *s, buf_span part,
                              wit_bytes *out, buf_fault *error) {
  (void)call;
  if (part.f_start > s->size) {
    *error = buf_fault_start;
    return false;
  }
  if (part.f_size > s->size - part.f_start) {
    *error = buf_fault_end;
    return false;
  }
  *out = (wit_bytes){s->data + part.f_start, part.f_size};
  return true;
}

static buf_payload buf_echo(wit_call *call, buf_payload input) {
  (void)call;
  return input;
}

static buf_list_char buf_characters(wit_call *call, buf_list_u32 codes) {
  (void)call;
  return (buf_list_char){codes.data, codes.size};
}

static bool buf_check(wit_call *call, wit_bytes bytes) {
  (void)call;
  return bytes.size != 0;
}

static buf_stats buf_snapshot_counts(wit_call *call) {
  counts *stats = wit_data(call);
  return (buf_stats){stats->created, stats->dropped};
}

int main(int argc, char **argv) {
  counts stats = {0}, saved = {0};
  const wit_provider providers[] = {
    {&buf_interface, &stats}, {&arc_interface, &saved}, {&env_interface, NULL}
  };
  int status;
  if (argc == 3 && !strcmp(argv[1], "--isolated")) {
    status = wit_run(argv[2], NULL, providers, 3);
  } else if (argc == 4 && !strcmp(argv[1], "--fail-batch")) {
    stats.fail_batch = true;
    status = wit_command(argc - 1, argv + 1, providers, 2);
  } else {
    status = wit_command(argc, argv, providers, 2);
  }
  if (stats.created != stats.dropped || saved.created != saved.dropped) {
    fputs("Unreleased snapshot\n", stderr);
    return 3;
  }
  if (stats.created || saved.created) printf("Released %u buffer and %u archive snapshots\n", stats.dropped, saved.dropped);
  return status;
}
