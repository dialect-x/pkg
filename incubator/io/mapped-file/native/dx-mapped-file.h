#ifndef DX_MAPPED_FILE_H
#define DX_MAPPED_FILE_H

#include <wasmtime.h>

// Maps a stable regular file read-only for every instance created with this linker.
// The caller may close fd after the call and must prevent writes and truncation until teardown.
// Wasmtime releases the mapping with the last reference to the host function.
wasmtime_error_t *dx_mapped_file_link(wasmtime_linker_t *linker, int fd);

#endif
