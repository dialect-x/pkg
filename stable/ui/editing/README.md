# Editing

[Prose](prose.dx) provides bounded previews, word counts, selection checks and a range for the changed part of a text.
[Find](find.dx) scans for literal matches and replaces the current match or all matches within a caller-supplied size limit.
[Terms](terms.dx) matches words across the fields of a record.
Build a folded row once with `terms/row`, parse each query with `terms/parse` and call `terms/matches`.
Parsing keeps the first occurrence of each case-folded word.
The words can occur in any order.
Each word must fit inside one field.
All three modules use only the dX standard library.

Use `prose/grapheme-preview` to keep combining marks, flags and joined emoji together.
Both preview functions collapse ASCII whitespace and fit the result into a UTF-16 budget including the ellipsis.
When the next cluster would cross the cut, the grapheme preview omits the whole cluster.
It preserves the original spelling, including decomposed accents.
The budget counts code units, so measure rendered or terminal width separately.

```dx
(import prose)
(import std/text)

(test "the accent stays with its letter"
  (and (text/= (prose/grapheme-preview "cafe\u0301 noir" 5) "caf…")
    (text/= (prose/grapheme-preview "cafe\u0301 noir" 6) "cafe\u0301…")))
```

Selections use UTF-16 code units and exclude the end offset.
The seedling below occupies two units.
The replacement fills the same span.

```dx
(import find)
(import std/text)

(test "a literal replacement selects the new text"
  (let search (find/next (find/open "x🌱x" "🌱"))
    (match (find/replace search (variant find/Scope Current) "ok" 4)
      ((Some r)
        (and (text/= (get r value) "xokx") (= (get (get r after) start) 1) (= (get (get r after) end) 3)))
      (_ false))))
```

Call `find/open` again after changing the source text or the query.
The search value still describes the string used to create it.
A refused replacement returns `None` and leaves the original string intact.

For a search box, keep a row until its source fields change.
In this example each word can match either the title or the description.

```dx
(import terms)

(test "find a note by its title and description"
  (let note (terms/row 2 (lambda [i] (if (= i 0) "Green tea" "Straße 18")))
    (and (terms/matches note (terms/parse "STRASSE  Tea"))
      (! (terms/matches note (terms/parse "teastrasse"))))))
```

Run `dx test .` and `dx test --markdown .` in this directory.
