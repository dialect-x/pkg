# Editing

[Prose](prose.dx) provides bounded previews, word counts, selection checks and a range for the changed part of a text.
[Find](find.dx) scans for literal matches and replaces the current match or all matches within a caller-supplied size limit.
Both use only the dX standard library.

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

Run `dx test .` and `dx test --markdown .` in this directory.
