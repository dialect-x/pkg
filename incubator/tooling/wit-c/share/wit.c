#include "wit-binding.h"

#include <stdlib.h>
#include <string.h>

typedef struct binding binding;
typedef struct slot {
  void *value;
  const wit_resource *type;
  uint32_t next;
} slot;

struct wit_host {
  binding *interfaces;
  uint32_t types;
  slot *slots;
  uint32_t size, free;
};

// Wasmtime can invoke a resource destructor after the importing function returns.
typedef struct {
  binding *owner;
  size_t index;
} callback;

struct binding {
  wit_host *host;
  binding *next;
  const wit_interface *api;
  uint32_t base;
  void *data;
  callback entries[];
};

typedef struct temp {
  struct temp *next;
  max_align_t data[];
} temp;

struct wit_call {
  binding *owner;
  wasmtime_context_t *context;
  wasmtime_error_t *error;
  temp *allocations;
  unsigned char *bytes;
  size_t remaining;
};

void *wit_data(wit_call *call) { return call->owner->data; }

bool wit_valid(wit_call *call) { return !call->error; }

void wit_fail(wit_call *call, const char *message) {
  if (!call->error) call->error = wasmtime_error_new(message);
}

void *wit_alloc(wit_call *call, size_t size) {
  temp *block = size <= SIZE_MAX - sizeof(temp) ? malloc(sizeof(temp) + size) : NULL;
  if (!block) {
    wit_fail(call, "Cannot allocate WIT call storage");
    return NULL;
  }
  block->next = call->allocations;
  call->allocations = block;
  return block->data;
}

enum { byte_block = 256 };

void *wit_alloc_bytes(wit_call *call, size_t size) {
  if (!size) size = 1;
  if (size > call->remaining) {
    // Keep the remaining space for smaller requests when this one needs more than half a block.
    if (size > byte_block / 2) return wit_alloc(call, size);
    unsigned char *block = wit_alloc(call, byte_block);
    if (!block) return NULL;
    call->bytes = block;
    call->remaining = byte_block;
  }
  unsigned char *data = call->bytes;
  call->bytes += size;
  call->remaining -= size;
  return data;
}

wit_string wit_text(const char *s) { return (wit_string){s, strlen(s)}; }

wit_string wit_copy(wit_call *call, wit_string s) {
  if (!s.size) return wit_text("");
  char *data = wit_alloc_bytes(call, s.size);
  if (!data) return wit_text("");
  memcpy(data, s.data, s.size);
  return (wit_string){data, s.size};
}

wit_host *wit_host_new(void) { return calloc(1, sizeof(wit_host)); }

void wit_host_delete(wit_host *host) {
  if (!host) return;
  for (uint32_t i = 0; i < host->size; ++i) {
    slot *s = &host->slots[i];
    if (s->value) s->type->drop(s->value);
  }
  free(host->slots);
  while (host->interfaces) {
    binding *item = host->interfaces;
    host->interfaces = item->next;
    free(item);
  }
  free(host);
}

// Zero denotes an empty free list, so slot numbers start at one.
static uint32_t reserve(wit_host *host) {
  if (!host->free) {
    uint32_t old = host->size, n = old ? old * 2 : 8;
    if (n <= old || SIZE_MAX / n < sizeof(slot)) return 0;
    slot *slots = realloc(host->slots, (size_t)n * sizeof(slot));
    if (!slots) return 0;
    for (uint32_t i = old; i < n; ++i)
      slots[i] = (slot){.next = i + 1 < n ? i + 2 : 0};
    host->slots = slots;
    host->size = n;
    host->free = old + 1;
  }
  uint32_t rep = host->free;
  host->free = host->slots[rep - 1].next;
  return rep;
}

static uint32_t type_id(const callback *cb) {
  return cb->owner->base + (uint32_t)cb->index;
}

static const wit_resource *resource_type(const callback *cb) {
  return &cb->owner->api->resources[cb->index];
}

static slot *lookup(const callback *cb, uint32_t rep) {
  wit_host *host = cb->owner->host;
  if (!rep || rep > host->size) return NULL;
  slot *s = &host->slots[rep - 1];
  return s->value && s->type == resource_type(cb) ? s : NULL;
}

static void release(wit_host *host, uint32_t rep) {
  slot *s = &host->slots[rep - 1];
  s->type->drop(s->value);
  *s = (slot){.next = host->free};
  host->free = rep;
}

static wasmtime_error_t *drop(void *data, wasmtime_context_t *context, uint32_t rep) {
  (void)context;
  callback *cb = data;
  if (!lookup(cb, rep)) return wasmtime_error_new("Invalid WIT resource");
  release(cb->owner->host, rep);
  return NULL;
}

void wit_discard(wit_call *call, size_t index, void *value) {
  if (value) resource_type(&call->owner->entries[index])->drop(value);
}

wit_val wit_own(wit_call *call, size_t index, void *value) {
  // The caller keeps its provider data even when the returned resource belongs to another interface.
  const callback *cb = &call->owner->entries[index];
  const wit_resource *type = resource_type(cb);
  wit_host *host = cb->owner->host;
  if (!value) return wit_invalid(call, "Missing WIT resource");
  uint32_t rep = wit_valid(call) ? reserve(host) : 0;
  if (!rep) {
    type->drop(value);
    return wit_invalid(call, "Cannot reserve WIT resource");
  }
  host->slots[rep - 1] = (slot){value, type, 0};
  wasmtime_component_resource_host_t *resource =
    wasmtime_component_resource_host_new(true, rep, type_id(cb));
  wit_val out = {.kind = WASMTIME_COMPONENT_RESOURCE};
  call->error = wasmtime_component_resource_host_to_any(call->context, resource, &out.of.resource);
  wasmtime_component_resource_host_delete(resource);
  if (!call->error) return out;
  release(host, rep);
  return wit_invalid(call, "Cannot transfer WIT resource");
}

void *wit_borrow(wit_call *call, const wit_val *arg, size_t index) {
  if (!wit_valid(call)) return NULL;
  if (arg && arg->kind == WASMTIME_COMPONENT_RESOURCE) {
    wasmtime_component_resource_host_t *resource;
    call->error = wasmtime_component_resource_any_to_host(call->context, arg->of.resource, &resource);
    if (call->error) return NULL;
    const callback *cb = &call->owner->entries[index];
    bool matches = !wasmtime_component_resource_host_owned(resource) &&
      wasmtime_component_resource_host_type(resource) == type_id(cb);
    uint32_t rep = wasmtime_component_resource_host_rep(resource);
    wasmtime_component_resource_host_delete(resource);
    slot *s = matches ? lookup(cb, rep) : NULL;
    if (s) return s->value;
  }
  wit_fail(call, "Expected a borrowed WIT resource of the declared type");
  return NULL;
}

static wasmtime_error_t *invoke(void *data, wasmtime_context_t *context,
    const wasmtime_component_func_type_t *type, wit_val *args, size_t nargs,
    wit_val *results, size_t nresults) {
  (void)type;
  callback *cb = data;
  const wit_function *f = &cb->owner->api->functions[cb->index];
  if (nargs != f->nargs || nresults != f->nresults)
    return wasmtime_error_new("Unexpected WIT argument or result count");
  // The callback and result conversion share the same storage until this invocation returns.
  unsigned char bytes[byte_block];
  wit_call call = {.owner = cb->owner, .context = context, .bytes = bytes, .remaining = sizeof bytes};
  wit_val value = f->invoke(&call, args);
  if (nresults && !call.error) *results = value;
  else if (value.kind != UINT8_MAX) wasmtime_component_val_delete(&value);
  while (call.allocations) {
    temp *block = call.allocations;
    call.allocations = block->next;
    free(block);
  }
  return call.error;
}

// Resolves an imported handle to the callback that owns its type and destructor.
static const callback *import_resource(const wit_host *host, const wit_resource *resource) {
  for (const binding *b = host->interfaces; b; b = b->next) {
    if (b->api != resource->owner) continue;
    if (strcmp(b->api->name, resource->owner_name)) return NULL;
    for (size_t i = 0; i < b->api->nresources; ++i) {
      const wit_resource *local = &b->api->resources[i];
      if (local->drop && !strcmp(local->name, resource->name)) return &b->entries[i];
    }
  }
  return NULL;
}

wasmtime_error_t *wit_host_add(wit_host *host, wasmtime_component_linker_t *linker,
                                const wit_interface *api, void *data) {
  size_t limit = (SIZE_MAX - sizeof(binding)) / sizeof(callback);
  if (api->nresources > UINT32_MAX - host->types ||
      api->nresources > limit || api->nfunctions > limit - api->nresources)
    return wasmtime_error_new("Too many WIT definitions");
  size_t n = api->nresources + api->nfunctions;
  binding *b = malloc(sizeof *b + n * sizeof(callback));
  if (!b) return wasmtime_error_new("Cannot allocate WIT interface");
  *b = (binding){host, host->interfaces, api, host->types, data};
  for (size_t i = 0; i < api->nresources; ++i) {
    const wit_resource *r = &api->resources[i];
    if (r->drop) {
      b->entries[i] = (callback){b, i};
    } else {
      const callback *source = r->owner_name ? import_resource(host, r) : NULL;
      if (!source) {
        free(b);
        return wasmtime_error_new("Missing or mismatched WIT resource owner");
      }
      b->entries[i] = *source;
    }
  }
  host->interfaces = b;
  host->types += (uint32_t)api->nresources;
  wasmtime_component_linker_instance_t *root = wasmtime_component_linker_root(linker), *instance = NULL;
  wasmtime_error_t *error = wasmtime_component_linker_instance_add_instance(
    root, api->name, strlen(api->name), &instance);
  for (size_t i = 0; !error && i < api->nresources; ++i) {
    const char *name = api->resources[i].name;
    callback *cb = &b->entries[i];
    if (cb->owner != b) continue;
    wasmtime_component_resource_type_t *type =
      wasmtime_component_resource_type_new_host(type_id(cb));
    error = wasmtime_component_linker_instance_add_resource(
      instance, name, strlen(name), type, drop, cb, NULL);
    wasmtime_component_resource_type_delete(type);
  }
  for (size_t i = 0; !error && i < api->nfunctions; ++i) {
    const char *name = api->functions[i].name;
    callback *cb = &b->entries[i + api->nresources];
    *cb = (callback){b, i};
    error = wasmtime_component_linker_instance_add_func(instance, name, strlen(name), invoke, cb, NULL);
  }
  if (instance) wasmtime_component_linker_instance_delete(instance);
  wasmtime_component_linker_instance_delete(root);
  return error;
}

static wasm_name_t name_of(const char *s) {
  wasm_name_t name;
  wasm_name_new(&name, strlen(s), s);
  return name;
}

static bool matches(const wasm_name_t *name, const char *s) {
  return name->size == strlen(s) && !memcmp(name->data, s, name->size);
}

wit_val wit_invalid(wit_call *call, const char *message) {
  wit_fail(call, message);
  // A containing list or record still needs a valid value for Wasmtime to drop.
  return wit_write_bool(false);
}

// The sentinel is consumed locally before values enter Wasmtime.
wit_val wit_unit(void) { return (wit_val){.kind = UINT8_MAX}; }

static wit_val *payload(wit_val value) {
  return value.kind == UINT8_MAX ? NULL : wasmtime_component_val_new(&value);
}

wit_val wit_result(bool ok, wit_val value) {
  wit_val out = {.kind = WASMTIME_COMPONENT_RESULT};
  out.of.result.is_ok = ok;
  out.of.result.val = payload(value);
  return out;
}

const wit_val *wit_option_value(wit_call *call, const wit_val *v) {
  if (v && v->kind == WASMTIME_COMPONENT_OPTION) return v->of.option;
  wit_fail(call, "Expected a WIT option");
  return NULL;
}

wit_val wit_option(wit_val value) {
  return (wit_val){.kind = WASMTIME_COMPONENT_OPTION, .of.option = payload(value)};
}

wit_val wit_variant(const char *name, wit_val value) {
  wit_val out = {.kind = WASMTIME_COMPONENT_VARIANT};
  out.of.variant.discriminant = name_of(name);
  out.of.variant.val = payload(value);
  return out;
}

wit_val wit_enum(const char *name) {
  wit_val out = {.kind = WASMTIME_COMPONENT_ENUM};
  out.of.enumeration = name_of(name);
  return out;
}

bool wit_arity(wit_call *call, const wit_val *v, size_t n) {
  if (v && v->kind == WASMTIME_COMPONENT_TUPLE && v->of.tuple.size == n) return true;
  wit_fail(call, "Unexpected WIT tuple");
  return false;
}

wit_val wit_tuple(wit_val *values, size_t n) {
  wit_val out = {.kind = WASMTIME_COMPONENT_TUPLE};
  wasmtime_component_valtuple_new_uninit(&out.of.tuple, n);
  for (size_t i = 0; i < n; ++i) out.of.tuple.data[i] = values[i];
  return out;
}

static bool valid_list(wit_call *call, const wit_val *v, size_t width) {
  if (v && v->kind == WASMTIME_COMPONENT_LIST && width && v->of.list.size <= SIZE_MAX / width)
    return true;
  wit_fail(call, "Expected a WIT list that fits in memory");
  return false;
}

void *wit_list_storage(wit_call *call, const wit_val *v, size_t width) {
  return valid_list(call, v, width) ? wit_alloc(call, v->of.list.size * width) : NULL;
}

wit_val wit_list(wit_call *call, const void *data, size_t n) {
  return wit_owned_list(call, data, wit_valid(call) ? n : 0);
}

wit_val wit_owned_list(wit_call *call, const void *data, size_t n) {
  wit_val out = {.kind = WASMTIME_COMPONENT_LIST};
  if ((n && !data) || n > UINT32_MAX || n > PTRDIFF_MAX / sizeof(wit_val)) {
    wit_fail(call, "Invalid WIT list");
    n = 0;
  }
  wasmtime_component_vallist_new_uninit(&out.of.list, n);
  return out;
}

wit_val wit_record(const char *const *names, wit_val *values, size_t n) {
  wit_val out = {.kind = WASMTIME_COMPONENT_RECORD};
  wasmtime_component_valrecord_new_uninit(&out.of.record, n);
  for (size_t i = 0; i < n; ++i) {
    out.of.record.data[i].name = name_of(names[i]);
    out.of.record.data[i].val = values[i];
  }
  return out;
}

size_t wit_case(wit_call *call, const wit_val *v, bool variant,
                const char *const *names, size_t n) {
  if (v && v->kind == (variant ? WASMTIME_COMPONENT_VARIANT : WASMTIME_COMPONENT_ENUM)) {
    const wasm_name_t *name = variant ? &v->of.variant.discriminant : &v->of.enumeration;
    for (size_t i = 0; i < n; i++) if (matches(name, names[i])) return i;
  }
  wit_fail(call, "Unexpected WIT case");
  return n;
}

uint32_t wit_read_flags(wit_call *call, const wit_val *v, const char *const *names, size_t n) {
  if (!v || v->kind != WASMTIME_COMPONENT_FLAGS || n > 32 || v->of.flags.size > n) {
    wit_fail(call, "Expected WIT flags");
    return 0;
  }
  uint32_t bits = 0;
  for (size_t i = 0; i < v->of.flags.size; ++i) {
    size_t j = 0;
    while (j < n && !matches(&v->of.flags.data[i], names[j])) ++j;
    if (j == n || (bits & (UINT32_C(1) << j))) {
      wit_fail(call, "Unknown or repeated WIT flag");
      return 0;
    }
    bits |= UINT32_C(1) << j;
  }
  return bits;
}

wit_val wit_write_flags(wit_call *call, uint32_t bits, const char *const *names, size_t n) {
  if (n > 32 || (n < 32 && (bits >> n))) return wit_invalid(call, "Undeclared WIT flag bits");
  size_t count = 0;
  for (uint32_t rest = bits; rest; rest &= rest - 1) ++count;
  wit_val out = {.kind = WASMTIME_COMPONENT_FLAGS};
  wasmtime_component_valflags_new_uninit(&out.of.flags, count);
  size_t next = 0;
  for (size_t i = 0; i < n; ++i) {
    if (bits & (UINT32_C(1) << i)) out.of.flags.data[next++] = name_of(names[i]);
  }
  return out;
}

const wit_val *wit_payload(wit_call *call, const wit_val *v, bool present) {
  if (!v || v->kind != WASMTIME_COMPONENT_VARIANT || (v->of.variant.val != NULL) != present) {
    wit_fail(call, "Unexpected WIT variant payload");
    return NULL;
  }
  return v->of.variant.val;
}

bool wit_fields(wit_call *call, const wit_val *v, const char *const *names, size_t n) {
  if (v && v->kind == WASMTIME_COMPONENT_RECORD && v->of.record.size == n) {
    size_t i = 0;
    while (i < n && matches(&v->of.record.data[i].name, names[i])) ++i;
    if (i == n) return true;
  }
  wit_fail(call, "Unexpected WIT record fields");
  return false;
}

#define SCALAR(name, type, tag, field) \
  type wit_read_##name(wit_call *call, const wit_val *v) { \
    if (v && v->kind == WASMTIME_COMPONENT_##tag) return v->of.field; \
    wit_fail(call, "Expected WIT " #name); \
    return 0; \
  } \
  wit_val wit_write_##name(type x) { \
    return (wit_val){.kind = WASMTIME_COMPONENT_##tag, .of.field = x}; \
  }

SCALAR(bool, bool, BOOL, boolean)
SCALAR(s8, int8_t, S8, s8)
SCALAR(u8, uint8_t, U8, u8)
SCALAR(s16, int16_t, S16, s16)
SCALAR(u16, uint16_t, U16, u16)
SCALAR(s32, int32_t, S32, s32)
SCALAR(u32, uint32_t, U32, u32)
SCALAR(s64, int64_t, S64, s64)
SCALAR(u64, uint64_t, U64, u64)
SCALAR(f32, float, F32, f32)
SCALAR(f64, double, F64, f64)

static bool unicode_scalar(uint32_t code) {
  return code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
}

uint32_t wit_read_char(wit_call *call, const wit_val *v) {
  if (v && v->kind == WASMTIME_COMPONENT_CHAR && unicode_scalar(v->of.character))
    return v->of.character;
  wit_fail(call, "Expected WIT character");
  return 0;
}

wit_val wit_write_char(wit_call *call, uint32_t code) {
  if (!unicode_scalar(code)) return wit_invalid(call, "Invalid WIT character");
  return (wit_val){.kind = WASMTIME_COMPONENT_CHAR, .of.character = code};
}

wit_string wit_read_string(wit_call *call, const wit_val *v) {
  if (v && v->kind == WASMTIME_COMPONENT_STRING)
    return (wit_string){v->of.string.data, v->of.string.size};
  wit_fail(call, "Expected WIT string");
  return wit_text("");
}

static wit_val checked_string(wit_call *call, wit_string s, const char *invalid_utf8) {
  if (!wit_valid(call) || s.size > UINT32_MAX || (s.size && !s.data))
    return wit_invalid(call, "Invalid WIT string");
  if (!wit_valid_text(s)) return wit_invalid(call, invalid_utf8);
  wit_val out = {.kind = WASMTIME_COMPONENT_STRING};
  wasm_name_new(&out.of.string, s.size, s.data ? s.data : "");
  return out;
}

wit_val wit_write_string(wit_call *call, wit_string s) {
  return checked_string(call, s, "Expected UTF-8 in WIT string");
}

// Returns the width of the next non-ASCII scalar or zero for invalid UTF-8.
static size_t multibyte_size(const unsigned char *s, size_t n) {
  if (n < 2) return 0;
  unsigned first = s[0];
  if (first < 0xc2 || first > 0xf4) return 0;
  unsigned second = s[1];
  if ((second & 0xc0) != 0x80) return 0;
  if (first < 0xe0) return 2;
  if (n < 3 || (s[2] & 0xc0) != 0x80) return 0;
  // The second byte rules out overlong encodings, surrogates and values above U+10FFFF.
  if (first < 0xf0) {
    if ((first == 0xe0 && second < 0xa0) || (first == 0xed && second >= 0xa0)) return 0;
    return 3;
  }
  if ((first == 0xf0 && second < 0x90) || (first == 0xf4 && second >= 0x90)) return 0;
  if (n < 4 || (s[3] & 0xc0) != 0x80) return 0;
  return 4;
}

bool wit_valid_text(wit_string text) {
  if (!text.data) return !text.size;
  const unsigned char *s = (const unsigned char *)text.data;
  size_t i = 0;
  for (;;) {
    // Skip complete ASCII words without assuming alignment or reading beyond the slice.
    while (text.size - i >= sizeof(uint64_t)) {
      uint64_t word;
      memcpy(&word, s + i, sizeof word);
      if (word & UINT64_C(0x8080808080808080)) break;
      i += sizeof word;
    }
    while (i < text.size && s[i] < 0x80) ++i;
    if (i == text.size) return true;

    // Stay in the scalar loop until the next ASCII run.
    do {
      size_t size = multibyte_size(s + i, text.size - i);
      if (!size) return false;
      i += size;
    } while (i < text.size && s[i] >= 0x80);
  }
}

const char *wit_terminate(wit_call *call, wit_string s) {
  if (!s.size) return "";
  if (!s.data || s.size == SIZE_MAX || memchr(s.data, 0, s.size)) return NULL;
  char *copy = wit_alloc_bytes(call, s.size + 1);
  if (!copy) return NULL;
  memcpy(copy, s.data, s.size);
  copy[s.size] = 0;
  return copy;
}

const char *wit_read_c_string(wit_call *call, const wit_val *v) {
  const char *s = wit_terminate(call, wit_read_string(call, v));
  if (!s) wit_fail(call, "Embedded NUL in C string");
  return s;
}

wit_val wit_write_c_string(wit_call *call, const char *s) {
  if (!s) return wit_invalid(call, "Expected a non-null C string");
  return checked_string(call, wit_text(s), "Expected UTF-8 from C string");
}

const char *wit_read_nullable_c_string(wit_call *call, const wit_val *v) {
  const wit_val *item = wit_option_value(call, v);
  return item ? wit_read_c_string(call, item) : NULL;
}

wit_val wit_write_nullable_c_string(wit_call *call, const char *s) {
  return wit_option(s ? wit_write_c_string(call, s) : wit_unit());
}

wit_bytes wit_read_bytes(wit_call *call, const wit_val *v) {
  if (!valid_list(call, v, 1)) return (wit_bytes){0};
  size_t n = v->of.list.size;
  uint8_t *data = wit_alloc_bytes(call, n);
  if (!data) return (wit_bytes){0};
  for (size_t i = 0; i < n; ++i) {
    data[i] = wit_read_u8(call, &v->of.list.data[i]);
    if (!wit_valid(call)) return (wit_bytes){0};
  }
  return (wit_bytes){data, n};
}

wit_val wit_write_bytes(wit_call *call, wit_bytes bytes) {
  wit_val out = wit_list(call, bytes.data, bytes.size);
  for (size_t i = 0; i < out.of.list.size; ++i) out.of.list.data[i] = wit_write_u8(bytes.data[i]);
  return out;
}
