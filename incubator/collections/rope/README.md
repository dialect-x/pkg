# Rope

Use `rope` to keep several versions of a text, edit an earlier version or paste a large selection without copying the whole document.
A rope is immutable.
Edits and slices can share unchanged parts of the tree, so keeping the previous value is enough to undo an edit.

## Edit an earlier version

Pass a half-open range and a replacement rope to `replace`.
An empty range inserts at the caret.
An empty replacement deletes the range.
Keep the original value if the edit returns `None`.

```dx
(import rope)
(import std/text)

(test "two edits share the same starting point"
  (let original (rope/of-text "red green blue")
    (match (rope/replace original 4 9 (rope/of-text "gold"))
      ((Some first)
        (match (rope/replace original 4 10 (rope/of-text ""))
          ((Some second)
            (and (text/= (rope/to-text first) "red gold blue")
              (text/= (rope/to-text second) "red blue")
              (text/= (rope/to-text original) "red green blue")))
          (_ false)))
      (_ false))))
```

## Read a selection

`code-unit-length` and all offsets count UTF-16 units from zero.
`code-unit-at` reads one raw unit, including either half of a surrogate pair, and returns `None` outside the text.
`slice` returns another rope.
Use `to-text` on the slice to read just that selection or pass it directly to `concat` or `replace`.

```dx
(import rope)
(import std/option)
(import std/text)

(test "paste a whole seedling"
  (let source (rope/of-text "a🌱b")
    (and (= (rope/code-unit-length source) 4)
      (option/is-none (rope/slice source 1 2))
      (match (rope/slice source 1 3)
        ((Some part)
          (match (rope/concat source part)
            ((Some pasted) (text/= (rope/to-text pasted) "a🌱b🌱"))
            (_ false)))
        (_ false)))))
```

`slice` and `replace` refuse reversed ranges, out-of-bounds offsets and cuts inside a surrogate pair.
Unpaired units survive an edit.
Two units can form a new pair across a join, so recheck offsets against the current rope.
CR and LF count separately.
The caller chooses line endings and grapheme boundaries.

`concat` and `replace` return `None` if the result would exceed 2,147,483,647 units.
A large rope assembled from repeated subtrees may exceed the memory available for one string.
Read only the slices you need.

## When to use it

The tree uses AVL balancing, cached lengths and leaves of at most 512 units.
Building or reading a whole document takes linear time.
Reading its length takes constant time.
Looking up a unit, slicing, joining and replacing with an existing rope take logarithmic time in the number of leaves.
Converting a string to a replacement rope also costs time proportional to that string.

Use `std/text` and its builder when assembling one string in order.
Use `std/text-change` for a batch of line and column edits to a flat string.
If you need a complete string after every keystroke, repeatedly flattening a rope can cost more than editing that string directly.

The library uses only the standard library.
Pin `incubator/collections/rope` in a [Git dependency](../../../README.md#try-a-package).
With the dependency name `document`, import `document/rope`.
