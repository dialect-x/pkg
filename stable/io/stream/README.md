# Chunked byte streams

Use [chunk/write-all](chunk.dx) when a host limits how much it can accept per call.
The callback receives each nonempty chunk in order.
Choose a positive limit and return an error to stop immediately.

```dx
(import chunk)
(import std/array)
(import std/byte-array)
(import std/result)

(test "a five-byte message needs three writes at a two-byte limit"
  (let/* [
    (message (byte-array/of-array (array/literal _ 104 101 108 108 111)))
    (calls (array/literal _ 0))
    (done (chunk/write-all message 2 (lambda [part]
      (do
        (array/set calls 0 (+ (array/get calls 0) 1))
        (if (<= (byte-array/length part) 2)
          (variant (result/T unit/T text/T) Ok ())
          (variant _ Err "too long"))))))]
    (and (result/is-ok done) (= (array/get calls 0) 3))))
```

For reads, `chunk/fold` skips empty chunks and stops at `None` or the first error.
See the [read and write tests](chunk.test.dx) for sample callbacks.

In a [separate project](../../../README.md#try-a-package) with the dependency name `stream`, import `stream/chunk`.
