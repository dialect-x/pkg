# Bounded UTF-8 lines

Use `line` to read LF-delimited records in chunks or [encode a record](#encode-one-record) for a byte stream.
You supply the byte limit per line and a callback.
The reader tracks an incomplete line across chunks, including a split UTF-8 scalar.
It needs no file or network access.

## Read two chunks

The bytes `195` and `169` encode `é`.
The LF that follows completes the first line at exactly two bytes.
The caller explicitly accepts the final `x` without an LF.

```dx
(import line)
(import std/array)
(import std/byte-array)
(import std/result)
(import std/text)
(import std/vector)

(test "a split UTF-8 character and a final line"
  (let/* [
    (out ((vector/create text/T)))
    (reader ((line/create text/T) 2
      (lambda [s] (do (vector/push out s) (variant _ Ok ())))))]
    (and
      (result/is-ok (line/feed reader (byte-array/of-array (array/literal _ 195))))
      (= (line/buffered reader) 1)
      (result/is-ok (line/feed reader (byte-array/of-array (array/literal _ 169 10 120))))
      (= (line/last-size reader) 2)
      (result/is-ok (line/finish reader :allow-final true))
      (match (array/of-vector out) ((:array "é" "x") true) (_ false)))))
```

## Encode one record

`line/encode` takes a text payload and its byte limit.
It returns UTF-8 bytes with one LF appended.
The limit excludes that LF.
Use this for protocols that split on LF or CRLF and require a single physical line.
For JSON, serialize the value first so line breaks inside a string are already escaped.

```dx
(import line)
(import std/byte-array)
(import std/result)

(test "a three-byte payload and a terminator"
  (match (line/encode "雪" 3)
    ((Ok bytes)
      (and (= (byte-array/length bytes) 4)
        (= (byte-array/get bytes 3) 10)))
    (_ false)))
```

- `TooLong` includes a negative limit or a frame too large for a byte array.
  The encoder checks the UTF-16 length as a lower bound before scanning for delimiters.
  It checks encoding errors before the exact byte limit.
- `LineBreak` rejects a raw CR or LF.
  The reader still passes incoming CR through.
- `InvalidText` carries the zero-based UTF-16 offset of the first unpaired surrogate in the payload.

## Boundaries and failure

- `create` counts bytes excluding LF.
  CR is part of the text and counts toward the limit.
  A zero limit accepts empty lines.
  A negative limit starts closed.
- `feed` delivers each complete line synchronously.
  The caller may reuse the input buffer after the call returns.
  Overflow returns `TooLong` as soon as the first excess byte arrives.
  A complete line that fails to decode returns `InvalidUtf8`.
- `finish` closes the reader.
  A pending line returns `Unterminated` unless you opt into final-line delivery.
  An empty suffix causes no callback.
- If the callback returns an error, the reader returns `Consumer` with that value.
  Every error during delivery or framing stops the current chunk and closes the reader.
  Calls to `feed` or `finish` after closure or during a callback return `Closed`.
  A rejected nested call leaves the outer call in control.
- `buffered` counts the pending bytes.
  On framing failure it reports the rejected length capped at the limit, even when the reader borrowed the input.
  It resets to zero before each callback.
- `last-size` starts at zero and reports the number of bytes presented to the most recent callback.
  It includes lines rejected by the callback.
  Framing failures leave it unchanged.

For bounded I/O callbacks that supply or receive raw byte chunks, see [Stream](../../../stable/io/stream).

## Try it

Run the tests and examples from the collection root with [the collection toolchain](../../../README.md#find-a-package).

```sh
dx test incubator/io/line-reader
dx test incubator/io/line-reader/README.md
```

Use the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/io/line-reader`.
For a dependency named `input`, import `input/line`.
