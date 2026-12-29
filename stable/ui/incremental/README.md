# Incremental computations

This library updates derived values after changes to their inputs.
It uses only the dX standard library and runs on a single thread.
It works in a command-line program without a window or an event loop.

## Try it

With [the collection toolchain](../../../README.md#find-a-package), run `dx test graph.test.dx README.md` in this directory.
The [tests](graph.test.dx) also cover shared inputs, changing branches and closing observers.

A warehouse reports how many items are available.
It can record a new stock count and a new reservation before anyone asks for the result.
The next read sees both changes at once.

```dx
(import graph :as g)
(import std/option)

(fn same [(a i32/T) (b i32/T)] bool/T (= a b))

(test "one report after two edits"
  (let/* [
    (stock (g/input 8 same))
    (held (g/input 2 same))
    (free (g/map2 (g/watch stock) (g/watch held) (lambda [s h] (- s h)) same))
    (report (g/observe free))
    (first (option/value-or (g/read report) -1))
    (_ (g/set-input stock 10))
    (_ (g/set-input held 7))
    (last (option/value-or (g/read report) -1))
    (_ (g/close report))]
    (and (= first 6) (= last 3) (option/is-none (g/read report)))))
```

## Use it in another project

Choose a reviewed commit of the [package collection](https://github.com/dialect-x/pkg) and copy its full ID with `git rev-parse HEAD`.
Replace `FULL_COMMIT_ID` in your project's `lib.dx`.

```lisp
(library "warehouse"
  (depend calc
    (git "https://github.com/dialect-x/pkg.git" "FULL_COMMIT_ID" "stable/ui/incremental")))
```

Save the example as `warehouse.test.dx` and change its first import to `(import calc/graph :as g)`.
Run `dx fetch`, then `dx test warehouse.test.dx`.
Keep the manifest and `dx.lock` together.
A fresh checkout can use `dx fetch --locked` and run the test offline.

## When work runs

`input` holds an immutable value.
Use `set-input` to replace it and `watch` to get its read-only signal.
Build new signals with `map` for one input or `map2` for two inputs of potentially different types.
Every dependency must appear explicitly in the graph.

`observe` connects a reader.
`read` updates the affected paths in dependency order and returns `Some value`.
A read between writes observes an intermediate state.
Readers share cached results.
There is no global scheduler.

`choose` follows a boolean signal and one of two existing branches.
When a choice first becomes live, it connects only to its condition.
The first read connects the selected branch.
The choice releases both connections once no observer or other signal needs it.
When it becomes live again, it waits until the next read to select a branch.
An inactive branch can still have other readers.
`reduce` combines a fixed array of signals in order using a balanced tree.
The operation must be associative.
An empty array gives `None`.

`close` removes one observer and disconnects unused branches.
It is safe to call twice.
Reads after close give `None`.
A retained signal can still hold its last published value.
Drop unused handles as well.

`stats` reports demand, pending invalidation, computation count and published changes without forcing work.
A write can mark a reader dirty even when its next read returns the same value.
If all of a signal’s inputs keep their published values, its calculation can be skipped.
A change to an unrelated input does not force the report.

## Choosing an equality test

A comparator that returns true keeps the previously published value.
All downstream consumers must consider the two values equivalent.
Use deterministic callbacks that never mutate inputs, read observers or reenter the graph.
The dX effect annotation alone cannot enforce that rule.
Represent recoverable failures as values and check the arithmetic range of your data.

Prefer direct calculation for a single cheap result.
For repeated edits to a small part of an expensive calculation, measure the graph alongside a full recomputation.
Include construction, the first read and disposal when the graph is short-lived.
