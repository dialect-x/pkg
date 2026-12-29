# Weighted LRU cache

Use `cache` for a small collection with independent limits on entry count and total weight.
For example, an editor can cache a few recent documents and limit their combined source bytes.
Keys need equality and must keep the same identity while stored.

```dx
(import cache)
(import std/equal)
(import std/text)

(struct/private Document [(path text/T) (revision i32/T)] :derive [equal/Eq])

(test "a recent document survives when the next one needs space"
  (let/* [
    (recent ((cache/create Document text/T) 3 6))
    (a (new Document "a" 1))
    (b (new Document "b" 1))]
    (and
      (cache/put recent a "abc" 3)
      (cache/put recent b "de" 2)
      (match (cache/lookup recent (new Document "a" 1)) ((Some "abc") true) (_ false))
      (cache/put recent (new Document "c" 2) "fgh" 3)
      (= (cache/size recent) 2)
      (= (cache/used recent) 6)
      (match (cache/lookup recent b) ((None) true) (_ false)))))
```

## Choosing the limits

Supply each weight in the same unit, such as source bytes.
The cache tracks the supplied numbers, including zero.
It does not measure heap use or recompute weights when a value changes.
A nonpositive capacity or a negative budget disables insertion.

A successful lookup, insertion or replacement makes the key the most recently used.
When a new value needs room, the cache evicts the least recently used entry repeatedly until both limits hold.
Even a zero-weight entry can be evicted first.
A negative or oversized weight makes `put` return `false` without changing the existing value or its place in the cache.

The cache uses a small array.
Lookup, insertion, removal and summing the weights take linear time in the number of entries.
For a cache with just an entry limit and hashable keys, dX also provides `std/lru`.

In a [separate project](../../../README.md#try-a-package), use the directory `incubator/collections/weighted-lru`.
With the dependency name `recent`, import `recent/cache`.
