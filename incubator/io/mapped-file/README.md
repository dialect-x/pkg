# Memory mapping for WASI components

Use [`dx:mmap/mapping@0.1.0`](wit/mmap.wit) to map regular files or allocate anonymous memory on a 64-bit POSIX host.
A file descriptor and its mappings have independent lifetimes.
Map a page-aligned range, close the descriptor and use each region until the guest unmaps or drops it.

The [native provider](native/provider.c) calls the operating system's [`mmap`](https://man7.org/linux/man-pages/man3/mmap.3p.html), `mprotect`, `msync`, `madvise`, `mlock`, `munlock`, `mincore` and `munmap`.
This package defines the WIT contract.
File descriptors and addresses stay in the host.
For read-only slices, record iteration and a core Wasm adapter for an application-selected file, see [file views](view.md).

**Keep every mapped file at least as large as the mapped range.**
Truncation by another writer can terminate the host process with a bus error.
A private mapping is copy-on-write and does not guarantee a snapshot of concurrent file changes.
Run trusted guests because the provider opens files with the host process's permissions.

## Count bytes before the first newline

Use [the collection toolchain](../../../README.md#find-a-package), wasm-tools 1.264.0, a C11 compiler and the Wasmtime 48 C API with WASI and component support.
Run these commands from the collection root.

```sh
set -eu
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
work=$(mktemp -d)
bash tools/build-host.sh -o "$work/host" mmap
bash tools/build-example.sh mmap "$work/guest"
printf '🍋Hello\nsecond' > "$work/data"
"$work/host" "$work/guest/app.wasm" "$work/data"
"$work/host" "$work/guest/app.wasm" "$work/data" Hello
```

The [command](example/app.dx.in) first prints `9` because the first line contains a four-byte emoji and five ASCII characters.
With `Hello` as the delimiter it prints `4`.
A missing delimiter returns the file length and an empty file returns zero without a mapping.

Use `region.find` for an arbitrary byte sequence, including binary data with embedded zeroes.
Pass a byte offset and a length to restrict the search.
The provider checks read access even for an empty sequence, which matches at the start of that range.
A match must fit entirely inside the range and the result is relative to the start of the region.
After a split each region has its own offset zero.

Only the delimiter and the result cross the component boundary.
The provider scans for the last byte with `memchr` and checks candidate prefixes in place.
When comparisons would revisit too many bytes, a prefix table keeps the remaining search linear.
The temporary table uses one `size_t` per delimiter byte.
Keep using `region.find-byte` for a single byte to avoid passing a list.

## Use the contract

The [example project](example/lib.dx.in) loads the published contract through `(depend files)` in its target world.
To consume a [Git pin](../../../README.md#try-a-package), change the local `files` dependency to a Git dependency on `incubator/io/mapped-file` and run `dx fetch`.
Add `import dx:mmap/mapping@0.1.0;` to your [WIT world](example/app.wit).
Generate the guest modules with `dx deps --wit --target app --write-adapters app` and verify them with `dx deps --wit --target app --check-adapters app`.
Build a [host](../../../tools/README.md) with the same contract to run the resulting component.

For example, the following function writes four bytes at the start of a writable file.
It extends shorter files and preserves any remaining bytes.

```lisp
(import incoming :as mm)
(import wit-type :as t)
(import std/result)

(fn store [(r t/resource--region)] (result/T unit/T t/record--system-error)
  (let zero (i64/from-i32 0)
    (do
      (try/result (mm/mapping--region--write r zero (byte-array/literal 1 2 3 4)))
      (mm/mapping--region--sync r zero (i64/from-i32 4) (variant _ case-wait)))))

; Stores a four-byte header through a shared mapping.
(fn header [(file t/resource--file)] (result/T unit/T t/record--system-error)
  (let/* [
    (length (i64/from-i32 4))
    (_ (try/result (mm/mapping--file--extend file length)))
    (r (try/result (mm/mapping--file--map file (i64/from-i32 0) length (variant _ case-shared) (variant _ case-read-write))))
    (answer (store r))]
    (do (t/drop--region r) answer)))
```

## Choose the mapping

| Operation | Behavior |
| --- | --- |
| `open`, `file.size`, `file.extend`, `file.close` | Read-only and read-write require an existing file. Create opens a new or existing file without truncation. Extend uses `ftruncate` only to grow a writable file. Coordinate size changes with other writers. |
| `file.map` | Map a nonempty range within the file. The file offset must be a multiple of `page-size()`. The length can end partway through a page. |
| `anonymous` | Allocate zero-filled pages with the requested access and sharing mode. |
| `region.protect`, `region.access` | Select no access, read, write or read-write. Shared writable mappings require a writable file. Private writes are possible on a read-only file. |
| `region.split` | At an interior page boundary, keep the prefix in the original resource and take ownership of the suffix. Protect or unmap either independently. |
| `region.read`, `region.write` | Transfer bytes by value. Use bounded chunks because the component runtime also needs storage for byte lists. |
| `region.fill`, `region.find-byte`, `region.find`, `region.copy-within` | Work directly on the native mapping. Search returns a region-relative byte offset. Copy accepts overlaps. |
| `region.sync` | Request synchronous or asynchronous writeback of a shared file range with [`msync`](https://man7.org/linux/man-pages/man3/msync.3p.html). Explicit sync reports errors before unmapping. |
| `region.advise` | Pass an access hint to [`madvise`](https://man7.org/linux/man-pages/man2/madvise.2.html). The `dont-need` hint can discard private changes on Linux. |
| `region.lock`, `region.unlock` | Keep pages resident with [`mlock`](https://man7.org/linux/man-pages/man3/mlock.3p.html) and release the lock with `munlock`. |
| `region.residency` | Return one byte per page from [`mincore`](https://man7.org/linux/man-pages/man2/mincore.2.html). A value of one reports a resident page at the time of the call. |
| `region.unmap` | Release all pages owned by this region and report the system result. |

Offsets and lengths use unsigned 64-bit WIT integers except for the 32-bit byte count of a single read.
The dX adapters use the bit patterns of `i64/T` and `i32/T`.
Byte operations allow an empty range at the end.
Sync, advice, locking, unlocking and residency queries require a page-aligned start and a positive length.
Get the page size from the host because it differs between systems.

Use `lock` to avoid page faults from swapping during a latency-sensitive operation.
The kernel locks every page touched by the range, even if the last page is partial.
This is a memory lock and does not prevent another writer from changing the file.
A host can refuse the request with `EAGAIN`, `ENOMEM` or `EPERM` because of resource limits or privileges.
After a successful lock, call `unlock` on the same range when finished.
Avoid overlapping lock requests because [Linux](https://man7.org/linux/man-pages/man2/mlock.2.html) and [Darwin](https://github.com/apple-oss-distributions/xnu/blob/main/bsd/man/man2/mlock.2) handle repeated locks differently.
Unmapping releases locks on the unmapped pages.

Drop each resource through `wit-type` even after a successful explicit close or unmap.
The host releases remaining resources on teardown.
Errors contain a native errno code, symbolic name when known and diagnostic.
Use the name for portable checks such as `EINVAL` for an invalid range or `EACCES` for a forbidden operation.
After an operating-system [`mprotect` failure](https://man7.org/linux/man-pages/man3/mprotect.3p.html), the provider blocks byte access until protection succeeds again.
This interface supports data mappings with host-selected addresses and does not expose executable mappings or fixed addresses.

## Check the implementation

```sh
bash incubator/io/mapped-file/tools/test-provider.sh
bash incubator/io/mapped-file/tools/test-provider.sh --sparse --sanitize
```

The [tests](tools/check.dx.in) exercise every operation through a WASI command.
The ordinary build checks that a locked page is resident and reuses one page of lock allowance after unlocking.
It reports when host policy prevents locking.
Run this build even when testing with sanitizers because AddressSanitizer can intercept the locking calls without locking any memory.
The optional sparse case maps a 4 GiB file plus four bytes on a filesystem that supports sparse files.
The sanitizer build needs AddressSanitizer and UndefinedBehaviorSanitizer.
