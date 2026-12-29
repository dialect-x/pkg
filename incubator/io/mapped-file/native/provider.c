#ifdef __linux__
#define _DEFAULT_SOURCE
#define _FILE_OFFSET_BITS 64
#endif

#include <errno.h>
#include <fcntl.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>

#include "mapping.h"

_Static_assert(sizeof(off_t) >= 8, "The mapping provider requires 64-bit file offsets");

struct mm_file {
  int fd;
  bool writable;
};

// Disjoint regions own whole pages except for the last page of the original mapping.
struct mm_region {
  uint8_t *base;
  size_t length;
  mm_protection access;
  bool may_write;
  bool shared_file;
};

static const char *name(int code) {
  switch (code) {
    case EACCES: return "EACCES";
    case EAGAIN: return "EAGAIN";
    case EBADF: return "EBADF";
    case EBUSY: return "EBUSY";
    case EEXIST: return "EEXIST";
    case EFBIG: return "EFBIG";
    case EINTR: return "EINTR";
    case EINVAL: return "EINVAL";
    case EIO: return "EIO";
    case EISDIR: return "EISDIR";
    case ELOOP: return "ELOOP";
    case EMFILE: return "EMFILE";
    case ENAMETOOLONG: return "ENAMETOOLONG";
    case ENFILE: return "ENFILE";
    case ENODEV: return "ENODEV";
    case ENOENT: return "ENOENT";
    case ENOMEM: return "ENOMEM";
    case ENOSPC: return "ENOSPC";
    case ENOTDIR: return "ENOTDIR";
    case ENXIO: return "ENXIO";
    case EOVERFLOW: return "EOVERFLOW";
    case EPERM: return "EPERM";
    case EROFS: return "EROFS";
    default: return "UNKNOWN";
  }
}

static bool fail(mm_system_error *error, int code) {
  *error = (mm_system_error){code, wit_text(name(code)), wit_text(strerror(code))};
  return false;
}

static uint64_t mm_page_size(wit_call *c) {
  (void)c;
  return (uint64_t)getpagesize();
}

static bool mm_open(wit_call *c, wit_string path, mm_open_mode mode, mm_file **out, mm_system_error *error) {
  const char *text = wit_terminate(c, path);
  if (!text) return fail(error, EINVAL);
  int flags = mode == mm_open_mode_read_only ? O_RDONLY : O_RDWR;
  if (mode == mm_open_mode_create) flags |= O_CREAT;
  int fd = open(text, flags | O_CLOEXEC | O_NONBLOCK, 0600);
  if (fd < 0) return fail(error, errno);
  struct stat st;
  int code = fstat(fd, &st) ? errno : S_ISREG(st.st_mode) ? 0 : ENODEV;
  if (code) {
    close(fd);
    return fail(error, code);
  }
  mm_file *file = malloc(sizeof *file);
  if (!file) {
    close(fd);
    return fail(error, ENOMEM);
  }
  *file = (mm_file){fd, mode != mm_open_mode_read_only};
  *out = file;
  return true;
}

static void mm_drop_file(mm_file *file) {
  if (file->fd >= 0) close(file->fd);
  free(file);
}

static bool mm_file_close(wit_call *c, mm_file *file, mm_system_error *error) {
  (void)c;
  if (file->fd < 0) return fail(error, EBADF);
  int fd = file->fd;
  file->fd = -1;
  return close(fd) == 0 || fail(error, errno);
}

static bool mm_file_size(wit_call *c, mm_file *file, uint64_t *out, mm_system_error *error) {
  (void)c;
  if (file->fd < 0) return fail(error, EBADF);
  struct stat st;
  if (fstat(file->fd, &st)) return fail(error, errno);
  *out = (uint64_t)st.st_size;
  return true;
}

static bool mm_file_extend(wit_call *c, mm_file *file, uint64_t size, mm_system_error *error) {
  uint64_t old;
  if (!mm_file_size(c, file, &old, error)) return false;
  if (!file->writable) return fail(error, EACCES);
  if (size > INT64_MAX) return fail(error, EOVERFLOW);
  return old >= size || ftruncate(file->fd, (off_t)size) == 0 || fail(error, errno);
}

static int permissions(mm_protection access) {
  switch (access) {
    case mm_protection_read: return PROT_READ;
    case mm_protection_write: return PROT_WRITE;
    case mm_protection_read_write: return PROT_READ | PROT_WRITE;
    default: return PROT_NONE;
  }
}

static bool create_mapping(mm_file *file, uint64_t offset, uint64_t length, mm_sharing kind,
                           mm_protection access, mm_region **out, mm_system_error *error) {
  if (!length) return fail(error, EINVAL);
  if (length > PTRDIFF_MAX) return fail(error, EOVERFLOW);
  bool shared = kind == mm_sharing_shared;
  bool writable = !file || !shared || file->writable;
  int prot = permissions(access);
  if (!writable && (prot & PROT_WRITE)) return fail(error, EACCES);
  int flags = shared ? MAP_SHARED : MAP_PRIVATE;
  if (!file) flags |= MAP_ANON;
  mm_region *r = malloc(sizeof *r);
  if (!r) return fail(error, ENOMEM);
  void *base = mmap(NULL, (size_t)length, prot, flags, file ? file->fd : -1, (off_t)offset);
  if (base == MAP_FAILED) {
    int code = errno;
    free(r);
    return fail(error, code);
  }
  *r = (mm_region){base, (size_t)length, access, writable, file && shared};
  *out = r;
  return true;
}

static bool mm_file_map(wit_call *c, mm_file *file, uint64_t offset, uint64_t length, mm_sharing kind,
                        mm_protection access, mm_region **out, mm_system_error *error) {
  uint64_t size;
  if (!mm_file_size(c, file, &size, error)) return false;
  if (offset % mm_page_size(c) || offset > size || length > size - offset) return fail(error, EINVAL);
  return create_mapping(file, offset, length, kind, access, out, error);
}

static bool mm_anonymous(wit_call *c, uint64_t length, mm_sharing kind, mm_protection access,
                         mm_region **out, mm_system_error *error) {
  (void)c;
  return create_mapping(NULL, 0, length, kind, access, out, error);
}

static void mm_drop_region(mm_region *r) {
  if (r->length) munmap(r->base, r->length);
  free(r);
}

static bool live(mm_region *r, mm_system_error *error) {
  return r->length != 0 || fail(error, EINVAL);
}

static bool mm_region_unmap(wit_call *c, mm_region *r, mm_system_error *error) {
  (void)c;
  if (!live(r, error)) return false;
  if (munmap(r->base, r->length)) return fail(error, errno);
  r->length = 0;
  r->base = NULL;
  return true;
}

static bool mm_region_length(wit_call *c, mm_region *r, uint64_t *out, mm_system_error *error) {
  (void)c;
  if (!live(r, error)) return false;
  *out = r->length;
  return true;
}

static bool mm_region_access(wit_call *c, mm_region *r, mm_protection *out, mm_system_error *error) {
  (void)c;
  if (!live(r, error)) return false;
  *out = r->access;
  return true;
}

static bool mm_region_split(wit_call *c, mm_region *r, uint64_t offset, mm_region **out, mm_system_error *error) {
  if (!offset || offset >= r->length || offset % mm_page_size(c)) return fail(error, EINVAL);
  mm_region *tail = malloc(sizeof *tail);
  if (!tail) return fail(error, ENOMEM);
  *tail = *r;
  tail->base += offset;
  tail->length -= offset;
  r->length = (size_t)offset;
  *out = tail;
  return true;
}

static bool mm_region_protect(wit_call *c, mm_region *r, mm_protection access, mm_system_error *error) {
  (void)c;
  if (!live(r, error)) return false;
  int prot = permissions(access);
  if (!r->may_write && (prot & PROT_WRITE)) return fail(error, EACCES);
  if (mprotect(r->base, r->length, prot)) {
    // A failed mprotect can change some pages, so block data access until the next successful call.
    r->access = mm_protection_none;
    return fail(error, errno);
  }
  r->access = access;
  return true;
}

static bool range(mm_region *r, uint64_t offset, uint64_t length, int required, mm_system_error *error) {
  if (!live(r, error)) return false;
  if (offset > r->length || length > r->length - offset) return fail(error, EINVAL);
  return (permissions(r->access) & required) == required || fail(error, EACCES);
}

static bool mm_region_read(wit_call *c, mm_region *r, uint64_t offset, uint32_t length,
                           wit_bytes *out, mm_system_error *error) {
  (void)c;
  if (!range(r, offset, length, PROT_READ, error)) return false;
  *out = (wit_bytes){r->base + offset, length};
  return true;
}

static bool mm_region_write(wit_call *c, mm_region *r, uint64_t offset, wit_bytes data, mm_system_error *error) {
  (void)c;
  if (!range(r, offset, data.size, PROT_WRITE, error)) return false;
  if (data.size) memcpy(r->base + offset, data.data, data.size);
  return true;
}

static bool mm_region_fill(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, uint8_t value,
                           mm_system_error *error) {
  (void)c;
  if (!range(r, offset, length, PROT_WRITE, error)) return false;
  if (length) memset(r->base + offset, value, (size_t)length);
  return true;
}

static bool mm_region_copy_within(wit_call *c, mm_region *r, uint64_t destination, uint64_t source,
                                  uint64_t length, mm_system_error *error) {
  (void)c;
  if (!range(r, source, length, PROT_READ, error) || !range(r, destination, length, PROT_WRITE, error))
    return false;
  if (length) memmove(r->base + destination, r->base + source, (size_t)length);
  return true;
}

static bool mm_region_find_byte(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, uint8_t value,
                                wit_option_u64 *out, mm_system_error *error) {
  (void)c;
  if (!range(r, offset, length, PROT_READ, error)) return false;
  uint8_t *hit = length ? memchr(r->base + offset, value, (size_t)length) : NULL;
  *out = (wit_option_u64){hit != NULL, hit ? (uint64_t)(hit - r->base) : 0};
  return true;
}

// Extends the longest needle prefix after one more byte.
static size_t advance(wit_bytes needle, const size_t *prefix, size_t matched, uint8_t byte) {
  while (matched && needle.data[matched] != byte) matched = prefix[matched - 1];
  return matched + (needle.data[matched] == byte);
}

// Uses the Knuth-Morris-Pratt prefix table for a linear scan of the remaining candidates.
static bool search_dense(mm_region *r, size_t start, size_t end, wit_bytes needle,
                         wit_option_u64 *out, mm_system_error *error) {
  const uint8_t *first = memchr(r->base + start, needle.data[0], end - start - needle.size + 1);
  if (!first) return true;
  start = (size_t)(first - r->base);
  size_t *prefix = needle.size <= SIZE_MAX / sizeof *prefix ? malloc(needle.size * sizeof *prefix) : NULL;
  if (!prefix) return fail(error, ENOMEM);
  prefix[0] = 0;
  for (size_t i = 1; i < needle.size; ++i) {
    prefix[i] = advance(needle, prefix, prefix[i - 1], needle.data[i]);
  }
  size_t matched = 0;
  for (size_t i = start; i < end; ++i) {
    matched = advance(needle, prefix, matched, r->base[i]);
    if (matched == needle.size) {
      *out = (wit_option_u64){true, i + 1 - needle.size};
      break;
    }
  }
  free(prefix);
  return true;
}

static bool mm_region_find(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, wit_bytes needle,
                           wit_option_u64 *out, mm_system_error *error) {
  if (needle.size == 1) return mm_region_find_byte(c, r, offset, length, needle.data[0], out, error);
  if (!range(r, offset, length, PROT_READ, error)) return false;
  if (!needle.size) {
    *out = (wit_option_u64){true, offset};
    return true;
  }
  *out = (wit_option_u64){0};
  size_t last = needle.size - 1, checked = 0, end = offset + length;
  for (size_t start = offset; needle.size <= end - start;) {
    const uint8_t *hit = memchr(r->base + start + last, needle.data[last], end - start - last);
    if (!hit) break;
    size_t pos = (size_t)(hit - r->base) - last;
    // Verify at most one needle beyond the number of bytes already skipped.
    if (checked > pos - offset) return search_dense(r, pos, end, needle, out, error);
    if (!memcmp(r->base + pos, needle.data, last)) {
      *out = (wit_option_u64){true, pos};
      break;
    }
    checked += needle.size;
    start = pos + 1;
  }
  return true;
}

static bool pages(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, mm_system_error *error) {
  if (!length || offset % mm_page_size(c)) return fail(error, EINVAL);
  return range(r, offset, length, 0, error);
}

static bool mm_region_sync(wit_call *c, mm_region *r, uint64_t offset, uint64_t length,
                           mm_flush how, mm_system_error *error) {
  if (!r->shared_file) return fail(error, EINVAL);
  if (!pages(c, r, offset, length, error)) return false;
  int flags = how == mm_flush_wait ? MS_SYNC : MS_ASYNC;
  return msync(r->base + offset, (size_t)length, flags) == 0 || fail(error, errno);
}

static bool mm_region_advise(wit_call *c, mm_region *r, uint64_t offset, uint64_t length,
                             mm_advice hint, mm_system_error *error) {
  if (!pages(c, r, offset, length, error)) return false;
  static const int advice[] = {
    [mm_advice_normal] = MADV_NORMAL,
    [mm_advice_random] = MADV_RANDOM,
    [mm_advice_sequential] = MADV_SEQUENTIAL,
    [mm_advice_will_need] = MADV_WILLNEED,
    [mm_advice_dont_need] = MADV_DONTNEED,
  };
  return madvise(r->base + offset, (size_t)length, advice[hint]) == 0 || fail(error, errno);
}

static bool mm_region_lock(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, mm_system_error *error) {
  if (!pages(c, r, offset, length, error)) return false;
  return mlock(r->base + offset, (size_t)length) == 0 || fail(error, errno);
}

static bool mm_region_unlock(wit_call *c, mm_region *r, uint64_t offset, uint64_t length, mm_system_error *error) {
  if (!pages(c, r, offset, length, error)) return false;
  return munlock(r->base + offset, (size_t)length) == 0 || fail(error, errno);
}

static bool mm_region_residency(wit_call *c, mm_region *r, uint64_t offset, uint64_t length,
                                wit_bytes *out, mm_system_error *error) {
  if (!pages(c, r, offset, length, error)) return false;
  uint64_t count = (length - 1) / mm_page_size(c) + 1;
  if (count > UINT32_MAX) return fail(error, EOVERFLOW);
  uint8_t *bits = wit_alloc(c, (size_t)count);
  if (!bits) return false;
  // Darwin takes char * and Linux takes unsigned char * for the byte vector.
  if (mincore(r->base + offset, (size_t)length, (void *)bits)) return fail(error, errno);
  for (size_t i = 0; i < count; ++i) bits[i] &= 1;
  *out = (wit_bytes){bits, (size_t)count};
  return true;
}
