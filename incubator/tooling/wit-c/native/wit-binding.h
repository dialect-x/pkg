#ifndef DX_WIT_BINDING_H
#define DX_WIT_BINDING_H

#include <limits.h>
#include <string.h>
#include "wit.h"

// Shares the component value representation with generated bindings.
typedef wasmtime_component_val_t wit_val;

// Describes a method or function in the generated interface.
typedef struct {
  const char *name;
  size_t nargs, nresults;
  wit_val (*invoke)(wit_call *, const wit_val *);
} wit_function;

// Declares a local destructor or identifies the provider that owns a shared resource.
typedef struct {
  const char *name;
  void (*drop)(void *);
  const wit_interface *owner;
  const char *owner_name;
} wit_resource;

// Lists resources and functions in their generated order.
struct wit_interface {
  const char *name;
  const wit_resource *resources;
  size_t nresources;
  const wit_function *functions;
  size_t nfunctions;
};

// Checks whether all arguments decoded successfully.
bool wit_valid(wit_call *);

// Converts a borrowed component resource to its typed native pointer.
void *wit_borrow(wit_call *, const wit_val *, size_t);

// Drops a non-null native handle returned with an unsuccessful status.
void wit_discard(wit_call *, size_t, void *);

// Transfers a native resource to the component instance.
wit_val wit_own(wit_call *, size_t, void *);

// Records a trap and returns a disposable value for a failed nested conversion.
wit_val wit_invalid(wit_call *, const char *);

// Marks a case without a payload or a function without a return value.
wit_val wit_unit(void);

// Constructs a WIT result with an optional payload.
wit_val wit_result(bool, wit_val);

// Returns a borrowed option payload or NULL for absence and reports invalid arguments.
const wit_val *wit_option_value(wit_call *, const wit_val *);

// Wraps a value as present or the unit sentinel as absent.
wit_val wit_option(wit_val);

// Constructs a named WIT variant with an optional payload.
wit_val wit_variant(const char *, wit_val);

// Constructs a WIT enum case.
wit_val wit_enum(const char *);

// Checks the number of items in a WIT tuple.
bool wit_arity(wit_call *, const wit_val *, size_t);

// Moves values in positional order into a WIT tuple.
wit_val wit_tuple(wit_val *, size_t);

// Reserves temporary storage for the native elements of a WIT list.
void *wit_list_storage(wit_call *, const wit_val *, size_t);

// Allocates a WIT list whose elements the generated writer must initialize.
wit_val wit_list(wit_call *, const void *, size_t);

// Visits every returned owner even when the call has already failed.
wit_val wit_owned_list(wit_call *, const void *, size_t);

// Moves values in declaration order into a WIT record.
wit_val wit_record(const char *const *, wit_val *, size_t);

// Finds a declared enum or variant case by its exact WIT name.
size_t wit_case(wit_call *, const wit_val *, bool, const char *const *, size_t);

// Converts an unordered set of WIT flag names to declaration-order bits.
uint32_t wit_read_flags(wit_call *, const wit_val *, const char *const *, size_t);

// Constructs a WIT flag set and rejects bits outside its declaration.
wit_val wit_write_flags(wit_call *, uint32_t, const char *const *, size_t);

// Checks whether a variant has the expected payload.
const wit_val *wit_payload(wit_call *, const wit_val *, bool);

// Checks the order and names of the fields in a WIT record.
bool wit_fields(wit_call *, const wit_val *, const char *const *, size_t);

// Holds an optional Unicode scalar value.
typedef struct { bool present; uint32_t value; } wit_option_char;

// Reads a Unicode scalar value from a WIT character.
uint32_t wit_read_char(wit_call *, const wit_val *);

// Rejects surrogates and values above U+10FFFF before returning a character to Wasmtime.
wit_val wit_write_char(wit_call *, uint32_t);

// Copies a WIT string to a C argument and traps on embedded NUL.
const char *wit_read_c_string(wit_call *, const wit_val *);

// Copies a borrowed C result and traps on NULL or malformed UTF-8.
wit_val wit_write_c_string(wit_call *, const char *);

// Reads a nullable C argument and preserves a present empty string.
const char *wit_read_nullable_c_string(wit_call *, const wit_val *);

// Copies a borrowed UTF-8 result or encodes NULL as an absent string.
wit_val wit_write_nullable_c_string(wit_call *, const char *);

// Represents an optional UTF-8 slice.
typedef struct { bool present; wit_string value; } wit_option_string;

// Represents an optional byte slice.
typedef struct { bool present; wit_bytes value; } wit_option_bytes;

// Borrows UTF-8 bytes from a WIT string.
wit_string wit_read_string(wit_call *, const wit_val *);

// Packs a WIT byte list into temporary call storage.
wit_bytes wit_read_bytes(wit_call *, const wit_val *);

// Checks that the list length fits in a C int before packing the bytes.
static inline wit_bytes wit_read_bytes_int(wit_call *call, const wit_val *v) {
  if (v && v->kind == WASMTIME_COMPONENT_LIST && v->of.list.size > INT_MAX) {
    wit_fail(call, "WIT byte count exceeds INT_MAX");
    return (wit_bytes){0};
  }
  return wit_read_bytes(call, v);
}

// Reserves zeroed call storage and supplies a non-null pointer even for an empty result.
static inline uint8_t *wit_output_buffer(wit_call *call, uint32_t size, uint32_t limit) {
  if (!wit_valid(call)) return NULL;
  if (size > limit) {
    wit_fail(call, "WIT byte count exceeds the C output buffer limit");
    return NULL;
  }
  uint8_t *data = wit_alloc(call, size ? size : 1);
  if (data) memset(data, 0, size);
  return data;
}

// Validates and copies a UTF-8 slice including embedded NULs.
wit_val wit_write_string(wit_call *, wit_string);

// Copies a byte slice after checking its pointer and length.
wit_val wit_write_bytes(wit_call *, wit_bytes);

// Declares conversions for scalars that can always be returned.
#define WIT_CONVERSIONS(name, type) \
  typedef struct { bool present; type value; } wit_option_##name; \
  type wit_read_##name(wit_call *, const wit_val *); \
  wit_val wit_write_##name(type)

WIT_CONVERSIONS(bool, bool);
WIT_CONVERSIONS(s8, int8_t);
WIT_CONVERSIONS(u8, uint8_t);
WIT_CONVERSIONS(s16, int16_t);
WIT_CONVERSIONS(u16, uint16_t);
WIT_CONVERSIONS(s32, int32_t);
WIT_CONVERSIONS(u32, uint32_t);
WIT_CONVERSIONS(s64, int64_t);
WIT_CONVERSIONS(u64, uint64_t);
WIT_CONVERSIONS(f32, float);
WIT_CONVERSIONS(f64, double);
#undef WIT_CONVERSIONS

#endif
