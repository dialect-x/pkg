# Read-only file views

For file creation, anonymous memory and writable mappings, see [the WIT provider](README.md).

Use `file/mapped` to search a large file or copy a small range into dX.
The application chooses one regular file and maps it with the [Wasmtime adapter](share/dx-mapped-file.h).
A guest can read the entire file.
It receives no file descriptor, host address or path.

**Keep the contents and file size stable throughout the mapping.**
A private mapping does not freeze a file.
Truncation by another writer can terminate the host process.
For a live stream, use [Stream](../../../stable/io/stream) instead.

## Try a view

The `view` namespace also works on byte arrays without the native adapter.
A slice borrows its bytes and starts counting at zero.
Changes to an underlying array remain visible through its slices.

```dx
(import view)
(import std/option)
(import std/utf8)

(fn first-line [(v view/T)] (option/T text/T)
  (let/* [
    (limit (i64/from-i32 4097))
    (size (view/length v))
    (head (try/option (view/slice v (i64/from-i32 0) (if (i64/< size limit) size limit))))
    (end (try/option (view/find-byte head 10)))
    (line (try/option (view/read head (i64/from-i32 0) (i64/low-bits end))))]
    (match (utf8/decode line)
      ((Ok s) (variant _ Some s))
      (_ (variant _ None)))))

(test "the reader copies only the first line"
  (let input (view/of-bytes (byte-array/literal 72 105 10 255))
    (match (first-line input) ((Some "Hi") true) (_ false))))

(test "a delimiter after the search limit does not complete the line"
  (let b (byte-array/repeat 65 4098)
    (do
      (byte-array/set b 4097 10)
      (match (first-line (view/of-bytes b)) ((None) true) (_ false)))))
```

The slice limits the search to 4,096 bytes of content plus one LF byte.
The final copy excludes LF.

## Scan records without copying them

`view/records` returns an iterator of borrowed views.
Pass `10` for LF-delimited records or `0` for NUL-delimited names.
Each pull searches for one terminator and excludes it from the result.
Two adjacent terminators produce an empty record between them.
A final terminator adds no extra record and a nonempty unterminated suffix counts as a record.
An empty view or a terminator outside 0 through 255 yields no records.

This example skips a binary record, finds the first record containing `=` and copies only that record.
It checks the 64-bit length before converting it to a copy count.

```dx
(import view)
(import std/iter)
(import std/option)
(import std/utf8)

(fn assignment [(v view/T)] (option/T text/T)
  (let/* [
    (records (view/records v 10))
    (row (try/option (iter/find records (lambda [r] (option/is-some (view/find-byte r 61))))))
    (n (view/length row))]
    (if (i64/> n (i64/from-i32 1024)) (variant _ None)
      (let data (try/option (view/read row (i64/from-i32 0) (i64/low-bits n)))
        (match (utf8/decode data)
          ((Ok s) (variant _ Some s))
          (_ (variant _ None)))))))

(test "only the matching record needs to be UTF-8"
  (let v (view/of-bytes (byte-array/literal 255 10 120 61 49 10 255))
    (match (assignment v) ((Some "x=1") true) (_ false))))
```

Each record starts at offset zero and borrows the same source as its parent.
An LF search leaves CR in the record.
Use the [line reader](../line-reader) for bounded UTF-8 input arriving in chunks.
On a mapping, each pull makes one host search when bytes remain.
For many short records, scanning pages copied with `read-into` can be faster.

## Choose an operation

Offsets and lengths of views use signed 64-bit integers.
Copy counts and destination indices use signed 32-bit integers.
All ranges include their start and exclude their end.

| Operation | Result |
| --- | --- |
| `view/length v` | Counts the bytes in `v`. |
| `view/slice v start end` | Borrows that part of the view or returns `None` for an invalid range. |
| `view/find-byte v byte` | Returns the first relative offset or `None` for an absent or invalid byte. |
| `view/records v byte` | Yields a borrowed view for each record separated by that byte. |
| `view/read v offset count` | Copies exactly that many bytes into a new array or returns `None` for an invalid range. |
| `view/read-into v offset out at count` | Copies into an existing array or returns `false` without writing if either range is invalid. |
| `view/find v bytes` | Returns the first relative offset of the byte sequence or `None` if absent. |

A single-byte search runs directly on the host bytes.
Reads copy through one 64 KiB transfer page into a WasmGC array.
Use `read-into` with a reusable buffer to bound guest memory.
For another source with a known size, supply the two callbacks described by [`view/of-source`](view.dx).
Use this constructor only when every valid range can be searched and copied in full.

### Find a sequence across pages

Use `view/find` for delimiters containing several bytes, including those that straddle a 64 KiB transfer boundary.
An empty pattern matches at zero even in an empty view.
Offsets count bytes from the start of the view.

```dx
(import view)
(import std/option)

(fn header [(v view/T)] (option/T view/T)
  (let end (try/option (view/find v (byte-array/literal 13 10 13 10)))
    (view/slice v (i64/from-i32 0) end)))

(test "the first blank line ends the borrowed header"
  (let v (view/of-bytes (byte-array/literal 65 13 10 66 13 10 13 10 67))
    (match (header v)
      ((Some head) (i64/= (view/length head) (i64/from-i32 4)))
      (_ false))))
```

The search asks the source for a possible final byte before copying data.
It checks isolated short candidates in a reusable buffer.
For long patterns or frequent candidates it uses a prefix table and carries partial matches between blocks.
The extra space depends on the pattern length and a block of at most 64 KiB.

## Embed a mapped file

[Pin the package](../../../README.md#try-a-package) at `incubator/io/mapped-file` with the dependency name `input`.
Save this module as `check.dx` and run `dx build --module check.dx -o check.wasm`.

```lisp
(import input/file)
(import input/view)
(import std/option)

; Checks the first four bytes of an image before decoding it.
(fn png-prefix [] bool/T
  (match (view/read (file/mapped) (i64/from-i32 0) 4)
    ((Some b)
      (and (= (byte-array/get b 0) 137) (= (byte-array/get b 1) 80)
        (= (byte-array/get b 2) 78) (= (byte-array/get b 3) 71)))
    (_ false)))
```

The ordinary `dx run` host does not provide the `dx_mapped_file_v1` import.
Get the [C source](share/dx-mapped-file.c) and [header](share/dx-mapped-file.h) from the same package revision as the dX code.
The [test host](tools/check-host.c) shows how to link and call the module.

On a development build of dX, [unpack](https://github.com/dialect-x/dx/blob/main/docs/spec/dependencies.md#unpacking-one-dependency) the verified package offline after fetching it as `input`.
Choose a new directory for the copy and point `WASMTIME_C_API` at the Wasmtime SDK.

```sh
dx fetch --locked --unpack input mapping
cc -std=c11 -I"$WASMTIME_C_API/include" -c mapping/share/dx-mapped-file.c -o dx-mapped-file.o
```

Add `-Imapping/share` when compiling your host and link `dx-mapped-file.o` with Wasmtime.
With dX v0.30.0 or earlier, get the C files from a checkout at the same commit.

1. Open a regular file for reading on a 64-bit POSIX host.
2. Call `dx_mapped_file_link(linker, fd)` before instantiating the guest.
   Handle any returned Wasmtime error and close the descriptor.
3. Use the linker only for guests that should share that file.
   Each instance can still read its mapping after the linker is deleted.
4. Release the stores and linker when done.
   Wasmtime unmaps the file when it drops the last reference to the host function.

Empty files work without a mapping.
A nonempty file must fit in the available virtual address space.

## Run the checks

With [the collection toolchain](../../../README.md#find-a-package), a C11 compiler and the Wasmtime 48 C API, run these commands from the collection root.

```sh
dx test incubator/io/mapped-file
dx test incubator/io/mapped-file/view.md
export WASMTIME_C_API=/absolute/path/to/wasmtime-c-api
bash incubator/io/mapped-file/tools/test-host.sh
```

Add `--sparse` to the last command on a filesystem with sparse file support to exercise a read across the 4 GiB boundary.
