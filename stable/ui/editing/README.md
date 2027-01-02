# Editing

[Prose](prose.dx) provides bounded previews, word counts, selection checks and a range for the changed part of a text.
[Line edit](line-edit.dx) moves or duplicates the lines touched by a selection.
[Form](form.dx) keeps track of named fields in a text template as you fill them.
[Find](find.dx) scans for literal matches and replaces the current match or all matches within a caller-supplied size limit.
[Terms](terms.dx) matches words across the fields of a record.
Build a folded row once with `terms/row`, parse each query with `terms/parse` and call `terms/matches`.
Parsing keeps the first occurrence of each case-folded word.
The words can occur in any order.
Each word must fit inside one field.
[Choice](choice.dx) ranks named items and returns their original values.
[Diff](diff.dx) compares two versions, locates conflicts and merges concurrent edits against a common base.
These modules use only the dX standard library.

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
Use well-formed UTF-16 for the source, query and replacement.
A search can locate one unit of a supplementary character, but `find/replace` refuses that edit.
Carriage returns and line feeds remain separate literal matches.

For a search box, keep a row until its source fields change.
In this example each word can match either the title or the description.

```dx
(import terms)

(test "find a note by its title and description"
  (let note (terms/row 2 (lambda [i] (if (= i 0) "Green tea" "Straße 18")))
    (and (terms/matches note (terms/parse "STRASSE  Tea"))
      (! (terms/matches note (terms/parse "teastrasse"))))))
```

## Move and duplicate lines

Pass `line-edit/plan` the unchanged text, a `prose/Selection` and an action.
Use `Up` or `Down` to swap the selected block with a neighboring line.
Use `Duplicate` to copy the block below itself and select the same part of the copy.
The selection keeps its direction.
Apply the returned patch once and use its `selection` in the new text.

A caret acts on its own line.
A selection ending at the start of the next line leaves that line alone.
The empty row after a final LF can be duplicated but cannot trade places with another line.
If a selection includes the line break and moves to an unterminated final line, its end stops at the end of the text.

```dx
(import line-edit :as line)
(import prose)
(import std/option)
(import std/text)

(test "move the seedling down and keep it selected"
  (let/* [
    (source "🌱\nleaf")
    (selection (new prose/Selection (new prose/Range 0 2) true))]
    (match (line/plan source selection (variant line/Action Down))
      ((Some patch)
        (let next (get patch selection)
          (and (text/= (option/value-or (prose/patched source patch) "") "leaf\n🌱")
            (= (get (get next range) start) 5)
            (= (get (get next range) end) 7)
            (get next backward))))
      (_ false))))
```

The planner returns `None` for invalid ranges, unpaired surrogates, carriage returns or a move past an edge.
It also refuses an insertion containing a null character or a result longer than 2,147,483,647 code units.

## Swap two pieces of text

Use `prose/transpose` to exchange two entries while keeping the separator between them.
Pass two nonempty, disjoint ranges and a caret or selection inside the first range.
The ranges may touch and either one may come first in the text.
Use half-open UTF-16 offsets at scalar boundaries.

```dx
(import prose)
(import std/option)
(import std/text)

(test "keep sage selected when the first entry moves to the right"
  (let/* [
    (s "🌱 sage  |  mint\n")
    (a (new prose/Range 0 7))
    (b (new prose/Range 12 16))
    (pick (new prose/Selection (new prose/Range 3 7) true))]
    (match (prose/transpose s a b pick)
      ((Some patch)
        (and (text/= (option/value-or (prose/patched s patch) "") "mint  |  🌱 sage\n")
          (match (get patch selection)
            ({range {start 12 end 16} backward true} true)
            (_ false))))
      (_ false))))
```

Apply the patch to the same version of the text.
If both entries have the same text, the selection still moves.
The planner returns `None` for invalid ranges, a selection outside the moving entry, malformed UTF-16 or a carriage return or null character anywhere in the replacement, including the separator.

## Fill named fields in a text template

Pass `form/begin` the whole text, a nonempty array of fields in document order and the final caret offset.
The first field starts active.
A field can be empty.
Leave at least one UTF-16 unit between fields and between the last field and the final caret so each caret belongs to at most one field.

After typing or pasting, pass the new text to `form/edited`.
It compares the parts before and after the active field, then adjusts the later ranges.
An edit that changes a fixed part or leaves malformed UTF-16 returns `None`.
Keep your text and end the session when a change no longer fits.

```dx
(import form)
(import prose)
(import std/array)
(import std/option)

(test "a longer departure moves the empty destination three places"
  (let/* [
    (from (new form/Field "From" (new prose/Range 1 4)))
    (to (new form/Field "To" (new prose/Range 10 10)))
    (trip (form/begin "[Zug] to []" (array/literal _ from to) 11))
    (changed (option/and-then trip (lambda [m] (form/edited m "[Zürich] to []"))))]
    (match (option/and-then changed (lambda [m] (form/step m (new prose/Range 7 7) false)))
      ((Some {selection {range {start 13 end 13}}}) true)
      (_ false))))
```

Use `form/step` with the current selection range and a direction.
For example, pass `false` on Tab and `true` on Shift Tab.
Its patch changes only the selection, so the movement needs no undo entry.
A forward step from the last field goes to the final caret.
Pass the resulting range or a mouse selection to `form/follow` to activate the field there.
A selection outside the fields or spanning two fields ends the session.

## Search a list of choices

Build a `choices/choice` for each available item in display order.
Pass the value to return, its title and an array of context strings such as a description or a group name.
The index captures the searchable text when you build it.
Rebuild an entry when its title or context changes.

`choices/find` returns the values of matching items.
It checks each word against the title and context using the same rules as `terms`.
An exact title ranks first, followed by a title prefix, a title containing all the words and finally a match that needs context.
Every comparison trims Unicode whitespace around the query and folds case.
As in `terms/parse`, ASCII whitespace separates words inside the query.
Exact and prefix comparisons also trim the ends of the title.
Ties keep input order.
A blank query returns all the values in their original order.

```dx
(import choice :as choices)
(import std/array)
(import std/equal)

(test "rank the name before a description and keep the original value"
  (let items (array/literal _
    (choices/choice 8 "Inspect" (array/literal _ "Show test results"))
    (choices/choice 3 "Test all" (array/literal _ "Check every file"))
    (choices/choice 5 "Test" (array/literal _ "Check one file")))
    (and (equal/same (choices/find items "test") (array/literal _ 5 3 8))
      (equal/same (choices/find items "results show") (array/literal _ 8))
      (equal/same (choices/find items "") (array/literal _ 8 3 5)))))
```

The caller controls which items to include and what to do with a selection.
For example, a command picker can insert the selected text into an editable field and wait for confirmation.

## Compare two versions

Pass the original and the working text to `diff/compare`.
Each hunk counts removed and added lines and locates them in the two inputs.
The half-open ranges include the line feed when present.
An empty side marks a boundary, including the end of the document.

For large changes, the default comparison can return a single replacement covering several edits.
Set `:review true` to separate edits around unique lines that remain in order.
Repeated lines can still leave more than one edit in a block.
Either mode gives a complete replacement.

Use `diff/focus` with the same texts, the hunks and a zero-based index to trim common edges within a hunk.
Use `diff/restore` to propose a patch against that exact working version.
The patch describes the old range, the insertion and a selection in the result.
A backward selection has its active end at the start of the range.
`prose/patched` verifies both ranges and rejects insertions containing a carriage return or null character.
It returns `None` if the resulting text has an unpaired surrogate.
An insertion that completes a pair is valid when the new selection also respects the pair.
An in-bounds patch can still refer to the wrong text.
Check that both versions are current before applying it.

```dx
(import diff)
(import prose)
(import std/option)
(import std/text)

(test "restore a deleted line and select its text"
  (let/* [
    (original "A\n🌱\nB\n")
    (working "A\nB\n")
    (changes (diff/compare original working :review true))]
    (match (diff/focus original working changes 0)
      ((Some hit)
        (match (diff/restore original working hit)
          ((Some patch)
            (and (text/= (option/value-or (prose/patched working patch) "") original)
              (match patch
                ({range {start 2 end 2} selection {range {start 2 end 5} backward false}} true)
                (_ false))))
          (_ false)))
      (_ false))))
```

## Compare concurrent edits

Start with the exact common version and both complete inputs.
`diff/merge` returns the combined text when edits agree or an unchanged line separates them.
Pass `:adjacent true` to allow neighboring line replacements that each keep their line count.
An insertion or deletion touching another edit still needs review.

### When the same line occurs several times

A clean merge can still need review when the same line occurs several times.
The comparison keeps the common prefix first, so deleting one of three identical lines looks like deleting the last line.
If another author edits the first line, the merger sees two changes separated by an unchanged line.
The texts alone cannot tell you which copy the first author meant to delete.

```dx
(import diff)

(test "an identical prefix places the deletion at the end"
  (match (diff/merge "A\nA\nA\n" "A\nA\n" "B\nA\nA\n")
    ((Some "B\nA\n") true)
    (_ false)))
```

If both edits differ from each other and from the base, check `diff/unambiguous` on each side before relying on a pairing.
It returns true only for a unique longest pairing of equal lines by position.
A line includes its final LF when present.

```dx
(import diff)

(test "a separator identifies which copy disappeared"
  (and (! (diff/unambiguous "A\nA\nA\n" "A\nA\n"))
    (diff/unambiguous "A\n1\nA\n2\nA\n" "A\n1\nA\n2\n")))
```

The check ignores lines found in just one input.
It recognizes a unique subsequence in one pass.
It also checks up to 192 × 192 pairs in the remaining region, keeping one row of results.
For a larger region it searches near the diagonal and requires a pairing long enough to exclude alternatives outside the search.
A false result can indicate an actual tie or a comparison beyond this limit.
In either case review the changes before saving a combined edit.
A unique pairing alone does not establish that the edits agree.
Use `diff/merge` to check for conflicts.

### Resolve a disputed block

When merging fails, use `diff/conflicts` with the same arguments.
Each block gives a half-open UTF-16 range in `base`, `left` and `right`.
Slice each range from its own string.
An empty span marks a boundary, including the end of a file.
Several changes on one side can overlap a single change on the other.
The result groups the whole chain and omits independent edits.

```dx
(import diff)
(import std/array)

(test "find a disputed line even after the left side adds a header"
  (let conflicts (diff/conflicts "a\nb\nc\n" "🌙\na\nB\nc\n" "a\nx\nc\n")
    (and (= (array/length conflicts) 1)
      (match (array/get conflicts 0)
        ({base {start 2 end 4} left {start 5 end 7} right {start 2 end 4}} true)
        (_ false)))))
```

Pass one `diff/Choice` per block in the order returned by `diff/conflicts`.
The inputs and the adjacency setting must stay the same.
A missing or extra choice returns `None`.
Recompute the blocks if an input changes, even when the new count is identical.

```dx
(import diff)
(import std/array)
(import std/text)

(test "choose one side for each conflict and keep the independent header"
  (let sides (array/literal diff/Choice (variant _ Right) (variant _ Left))
    (match (diff/merge "a\nb\nc\nd\n" "🌙\na\nB\nc\nD\n" "a\nx\nc\ny\n" :choices sides)
      ((Some result) (text/= result "🌙\na\nx\nc\nD\n"))
      (_ false))))
```

Run `dx test .` and `dx test --markdown .` in this directory.
