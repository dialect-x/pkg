# Tar archives

Use `archive/read` to index uncompressed tar bytes in memory.
The caller sets an entry limit and keeps the input buffer for reading the returned ranges.
The reader accepts regular files and directories with UTF-8 names, POSIX ustar prefixes and short GNU headers.
It checks header checksums, octal lengths, block padding and the two-block trailer.
It rejects links, sparse files and extended headers.

```dx
(import archive)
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
```

Names are preserved, including duplicate or absolute paths.
Select the exact entries your application accepts before using them.
The reader has no filesystem access.
For gzip input, first call `std/gzip`’s `decode` with an output budget.
Use [the collection toolchain](../../../README.md#find-a-package) to run the examples.
