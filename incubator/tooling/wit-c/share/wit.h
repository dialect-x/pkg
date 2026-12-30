#ifndef DX_WIT_H
#define DX_WIT_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <wasmtime.h>
#include <wasmtime/component.h>

// Holds the interfaces and resources of one store.
typedef struct wit_host wit_host;

// Carries the arguments, temporary storage and failure state of one synchronous call.
typedef struct wit_call wit_call;

// Borrows UTF-8 bytes for the duration of a call without a trailing NUL.
typedef struct { const char *data; size_t size; } wit_string;

// Borrows arbitrary bytes for the duration of a call.
typedef struct { const uint8_t *data; size_t size; } wit_bytes;

// Describes a generated interface and its functions.
typedef struct wit_interface wit_interface;

// Initializes a table indexed by a generated WIT enum using prefixed C constants.
// Each suffix is the uppercase case name with hyphens replaced by underscores.
#define WIT_ENUM_VALUES(type, prefix) wcb_values_##type(prefix)

// Defines a resource method with no arguments and a WIT result.
// The guard receives the borrowed receiver and error output.
// Only a successful guard evaluates the value expression with the receiver named self.
#define WIT_GETTER(resource, method, ok_type, error_type, guard, value) \
  static bool resource##_##method(wit_call *call, resource *self, ok_type *out, error_type *error) { \
    (void)call; \
    if (!guard(self, error)) return false; \
    *out = (value); \
    return true; \
  }

// Creates an empty resource table for one guest instance.
wit_host *wit_host_new(void);

// Registers one generated interface before instantiation and borrows the provider's data.
// Register the declaring provider before any interface that imports its resources.
wasmtime_error_t *wit_host_add(wit_host *, wasmtime_component_linker_t *,
                               const wit_interface *, void *data);

// Releases remaining resources after the store and linker have been deleted.
void wit_host_delete(wit_host *);

// Returns the provider data passed to wit_host_add.
void *wit_data(wit_call *);

// Allocates temporary storage valid through conversion of the result.
// Returns NULL on allocation failure and records a trap for this call.
void *wit_alloc(wit_call *, size_t);

// Reserves temporary byte storage through conversion of the result.
// Use wit_alloc for typed objects that need stricter alignment.
// An empty request reserves one byte and an allocation failure records a trap and returns NULL.
void *wit_alloc_bytes(wit_call *, size_t);

// Borrows a NUL-terminated UTF-8 string without its terminator.
wit_string wit_text(const char *);

// Checks that the bytes encode Unicode scalar values, allowing embedded NUL.
bool wit_valid_text(wit_string);

// Returns a NUL-terminated string borrowed for this call.
// Returns NULL for embedded NUL or an allocation failure, which also records a trap.
const char *wit_terminate(wit_call *, wit_string);

// Copies a string into temporary storage before its native owner releases it.
wit_string wit_copy(wit_call *, wit_string);

// Records a trap for a native failure that cannot be represented in the WIT result.
void wit_fail(wit_call *, const char *);

#endif
