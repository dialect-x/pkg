# Tar archives

Use `archive/read` to index uncompressed tar bytes in memory.
The caller sets an entry limit and keeps the input buffer for reading the returned ranges.
The reader accepts regular files and directories with UTF-8 names, POSIX ustar prefixes and short GNU headers.
It checks header checksums, octal lengths, block padding and the two-block trailer.
It rejects links, sparse files and extended headers.

```dx
(import archive)
(import std/array)
(import std/byte-array)
(import std/utf8)
(import std/text)

(fn contents [(data byte-array/T)] text/T
  (match (archive/read data 64)
    ((Ok (:array {kind (File) start at end end}))
      (match (utf8/decode-range data at end) ((Ok text) text) (_ "invalid UTF-8")))
    ((Ok _) "expected one file")
    (_ "invalid archive")))

(test "an empty archive contains no file" (text/= (contents (byte-array/repeat 0 1024)) "expected one file"))

(test "a single file round trips through a bounded archive"
  (match (utf8/encode "Hello")
    ((Ok bytes)
      (match (archive/write (array/literal _ (new archive/Input "docs/greeting" bytes)) 2048)
        ((Ok data) (text/= (contents data) "Hello"))
        (_ false)))
    (_ false)))
```

The reader preserves names, including duplicate or absolute paths.
Select the exact entries your application accepts before using them.
The reader has no filesystem access.
For gzip input, first call `std/gzip`’s `decode` with an output budget.

`archive/write` takes an array of regular files and a byte limit that includes headers, padding and the two-block trailer.
It preserves input order, uses mode `0644` and sets timestamps and owner IDs to zero.
Use `(archive/write files limit :read-only true)` for reference sources or other files that should open read-only.
This records mode `0444` on each file.
The extractor decides which permissions to apply.
Sort the inputs by path before writing if the source order can vary.

Each path must be unique, relative and free of NULs, colons, backslashes and empty, `.` or `..` components.
A path must fit in 100 UTF-8 bytes or split at a slash into a prefix of up to 155 bytes and a name of up to 100 bytes.

Use [the collection toolchain](../../../README.md#find-a-package) to run the examples.
