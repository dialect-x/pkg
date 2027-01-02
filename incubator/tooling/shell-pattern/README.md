# Shell patterns

Use `pattern/try-compile` once and apply the result to many strings.
A match covers the whole string.
Stars and question marks can match a leading dot or a slash.
For path components and recursive directory wildcards, see `std/glob`.

```dx
(import pattern)
(import std/array)

(test "select release labels from multiple groups"
  (match (pattern/try-compile "*/v[[:digit:]]*")
    ((Ok p)
      (let names (array/literal _ ".tools/v3" "ui/core/v1" "tools/vnext" "v2")
        (match (array/filter names (lambda [s] (pattern/matches p s)))
          ((:array ".tools/v3" "ui/core/v1") true)
          (_ false))))
    (_ false)))
```

## Remove a prefix or suffix

`pattern/remove-prefix` and `pattern/remove-suffix` remove the shortest matching part at the requested end.
Pass `:longest true` for the longest one.
A mismatch leaves the input unchanged.
A star alone can match both the empty string and the entire input.

```dx
(import pattern)
(import std/text)

(test "drop the first or the last directory boundary"
  (match (pattern/try-compile "*/")
    ((Ok p)
      (and (text/= (pattern/remove-prefix p "lib/ui/form.dx") "ui/form.dx")
        (text/= (pattern/remove-prefix p "lib/ui/form.dx" :longest true) "form.dx")))
    (_ false)))

(test "drop a filename extension"
  (match (pattern/try-compile ".*")
    ((Ok p) (text/= (pattern/remove-suffix p "form.test.dx") "form.test"))
    (_ false)))
```

## Protect literal text

Use `pattern/try-compile-fragments` to combine pattern syntax with literal data.
The caller supplies the fragments after interpreting any quoting or substitutions.
A `Literal` marks each of its characters as quoted.
Within brackets these characters can be members or range endpoints.
Quote characters in the input string have no special meaning to the matcher.

```dx
(import pattern)
(import std/array)

(test "a literal component may contain stars and brackets"
  (let parts (array/literal pattern/Fragment
    (variant _ Literal "ui[*]/")
    (variant _ Pattern "*.dx"))
    (match (pattern/try-compile-fragments parts)
      ((Ok p)
        (and (pattern/matches p "ui[*]/form.dx")
          (! (pattern/matches p "ui*/form.dx"))))
      (_ false))))
```

## Look up a literal directly

Use `pattern/as-literal` to decide whether a lookup needs pattern matching.
It returns the literal text after interpreting escapes, including an empty string.
Active wildcards and bracket expressions return `None`, even for a single member such as `[a]`.
For example, a file browser can look up a literal component by name and list the directory only for a pattern.

```dx
(import pattern)

(test "a quoted star needs no directory listing"
  (match (pattern/try-compile "build\\*.dx")
    ((Ok p) (match (pattern/as-literal p) ((Some "build*.dx") true) (_ false)))
    (_ false)))
```

## Syntax and text

- `*` matches zero or more Unicode scalars.
  Consecutive stars work like one star.
- `?` matches one scalar.
  A combining mark counts separately.
- `[abc]` matches one of the listed scalars and `[!abc]` matches any other scalar.
  A leading `]` after the opening bracket or the optional `!` belongs to the list.
  An unmatched opening bracket is literal.
- `[a-z]` uses inclusive scalar values.
  A hyphen at the end of a list is literal.
  Matching is case sensitive and independent of the locale.
- `[[:digit:]]` matches an ASCII digit.
  The available ASCII classes are `alnum`, `alpha`, `blank`, `cntrl`, `digit`, `graph`, `lower`, `print`, `punct`, `space`, `upper` and `xdigit`.
- A backslash in a `Pattern` fragment quotes the following scalar, including across a fragment boundary.
  A final unpaired backslash is literal.

Each fragment must contain well-formed UTF-16.
Both compilation functions report the first unpaired surrogate as a zero-based UTF-16 offset in the combined input.
An ill-formed subject never matches and both removal functions return it unchanged.
The module reads no files and starts no processes.

Tested with [dX v0.57.0](https://github.com/dialect-x/dx/releases/tag/v0.57.0).
