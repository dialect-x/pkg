# Markdown sections

Use `section` when you have an array of lines and need to read one section within a byte limit.
The index keeps original row offsets even if two headings have the same title.
Each section ends before the next heading at **any** level.

For example, an editor can use the second entry in the index to select a section and keep its child heading for the next page.

```dx
(import section)
(import std/array)
(import std/equal)

(test "a page stops before the child heading"
  (let lines (array/literal _ "Intro" "# Café" "雪" "## More" "Later")
    (match (section/index lines)
      ((Ok (:array _ item _))
        (match (section/select-at lines (get item offset) 11)
          ((Ok rows) (equal/same rows (array/literal _ "# Café" "雪")))
          (_ false)))
      (_ false))))
```

The example fits exactly.
The heading uses seven UTF-8 bytes, the line break uses one and `雪` uses three.
A limit of ten returns an error and leaves the input intact.

## Input and boundaries

Pass one string per row without its line terminator.
Use the same rows for indexing and selection.

- `section/index` returns the sections in input order.
  Each `Section` records its title, heading level, zero-based row offset, row count and UTF-8 byte count including one LF between its rows.
  Empty input gives an empty index.
  Rows before the first heading form one level-zero section with an empty title.
- A heading opens with one to six hashes after up to three spaces, then a space, tab or end of line.
  The title retains inline markup and drops surrounding whitespace and an optional separated run of closing hashes.
  Underlined headings, list nesting and block quotes have no special treatment.
- Fences of three or more backticks or tildes hide headings through a matching close of at least the opening width.
  Either marker line can start with up to three spaces.
  A backtick opener cannot include another backtick in its info string.
  Only spaces or tabs can follow a closing marker.
  An unfinished fence hides the rest of the input.
  A first row of exactly `---` hides headings through a matching row in the next 24 rows, if present.
  All these rows remain in the returned text.
- `section/select-at` accepts only an indexed starting offset and returns whole rows.
  It rejects an interior offset or an insufficient byte limit.
  Both operations report invalid UTF-8.

Use `std/markdown` for parsed blocks and inline content.
For heading fragments, links and a subtree including child sections, see [Documentation](../../../stable/tooling/documentation).

## Try it

With [the collection toolchain](../../../README.md#find-a-package), run the tests and the example from the repository root.

```sh
dx test incubator/tooling/markdown
dx test incubator/tooling/markdown/README.md
```

Follow the [Git pin example](../../../README.md#try-a-package) with the directory `incubator/tooling/markdown`.
For a dependency named `doc`, import `doc/section`.
