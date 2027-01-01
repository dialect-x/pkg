# Terminal frames and expandable lists

Use [cell](cell.dx) to measure and style rows and [frame](frame.dx) to arrange them in a viewport.
[ANSI](ansi.dx) produces a bounded string and the exact part of the frame that fits.
The library performs no terminal I/O.
A host owns raw mode, terminal modes, input, output and cleanup.

For multiline drafts and command completion, see the [line-oriented terminal helpers](../terminal).
For programs that schedule commands or timers, see [Runtime](../../../stable/ui/runtime).

## Build a frame

Columns, rows and pointer coordinates start at zero.
Unused cells on a targeted row belong to the same target.
Each display unit has one lead cell followed by a continuation for every additional column.
The cursor can sit on a lead cell or a blank.
A cursor outside the viewport or on a continuation is hidden.

```dx
(import ansi)
(import cell)
(import frame)
(import std/array)
(import std/text)

(test "a byte limit removes the second row and its pointer target"
  (let/* [
    (rows (array/literal _
      (frame/line (cell/line "a京" 3) :target 10)
      (frame/line (cell/line "end" 3) :target 20)))
    (surface (frame/create 3 2 rows))
    (result (ansi/render surface false 4))
    (shown (get result visible))]
    (and (text/= (get result text) "a京")
      (match (frame/hit shown 2 0) ((Some 10) true) (_ false))
      (match (frame/hit shown 0 1) ((None) true) (_ false)))))
```

The byte budget includes UTF-8 text, LF separators and any style escapes.
Only complete rows are emitted.
The host accounts separately for cursor placement, clearing the viewport and any LF to CRLF conversion.
Keep the visible frame for hit testing until the next draw.

## Repaint a full screen

Use `ansi/repaint` when the application owns the entire screen.
The first call homes the cursor and erases the screen before writing.
For subsequent draws, pass the previous result of `ansi/render` only if the display still matches it.
Omit it after a resize, external output or a failed write.

```dx
(import ansi)
(import cell)
(import frame)
(import std/array)
(import std/text)

(test "an unchanged screen needs no writes until a refresh"
  (let/* [
    (rows (array/literal _ (frame/line (cell/line "North" 9))))
    (display (ansi/render (frame/create 9 2 rows) false 128))]
    (and (text/= (ansi/repaint display) "\u001b[H\u001b[2JNorth")
      (text/= (ansi/repaint display :previous display) ""))))
```

A repaint writes at most seven bytes more than the rendered text, before LF conversion.
It replaces whole rows, so a change can erase a longer label or a wide character safely.
It redraws the last row to leave the cursor where a complete repaint would end.
The host still positions any visible cursor and adopts the new pointer targets even when no text changed.
Reserve a column when the terminal wraps at the right edge.

## Update a list

[Inspector](inspector.dx) takes a source, two pure rendering functions and typed messages.
The model stores selection and scroll state along with the wrapped detail for the open item.
Passing renderers separately lets a Wasm host keep data in a global without storing callback fields.

```dx
(import ansi)
(import cell)
(import inspector)
(import std/array)
(import std/text)

(test "open the second row without changing the original selection"
  (let/* [
    (names (array/literal _ "north" "south"))
    (source (new inspector/Source "Stations" "Empty" (array/length names) names))
    (render (new (inspector/Renderer (array/T text/T))
      (lambda [data index width] (cell/line (array/get data index) width))
      (lambda [data index width]
        (array/literal _ (cell/line (text/format "Stop at " (array/get data index)) width)))))
    (initial (inspector/create source 30 8))
    (open (inspector/update render (variant _ Navigate (variant _ Pick 1)) initial))
    (shown (ansi/render (inspector/view render open) false 4096))]
    (and (= (get (inspector/selection initial) selected) 0)
      (= (get (inspector/selection open) selected) 1)
      (text/contains (get shown text) "Stop at south"))))
```

The source count must match the accessible indices of its data.
Keep the data and renderers stable between updates.
Use `replace` when changing data or rendering policy.
It also accepts a count of rows dropped from the front.
[Disclosure](disclosure.dx) exposes the selection reducer independently.

Use `Resize` with the drawable width and height.
Reserve the last column in hosts where autowrap could scroll the screen.
The inspector uses at most 240 columns and 128 lines.
The footer shows only complete keyboard hints that fit the width.
Below five lines it uses spare space after the list and detail.
An empty list shows only the exit binding.
Use `:title` and `:footer` on `inspector/view` for a temporary prompt or alternate bindings.
These plain labels stay on inert rows and do not replace the source, selection or cached detail.
Clicking a different row opens it and clicking the selected row toggles it.
Use the arrow keys or `j` and `k` to move, Home and End to jump and Space or Enter to toggle.
Page keys and the mouse wheel scroll an open detail.
With the detail closed they move between items.

## Show progress in a long detail

Use `inspector/detail-range` for the wrapped rows in the current layout.
The interval starts at `first` and excludes `end`.
A closed detail reports zero for all three fields.
With an open detail, the viewport can be too short to show a row even when `total` is positive.
A byte limit on the final rendering can remove more rows.
Use the visible frame returned by `ansi/render` for hit testing.

Give `inspector/scroll-to` a zero-based wrapped row.
It clamps the offset to the last full page, so passing `total` shows the end.
Selection stays on the same item. Both calls reuse the wrapped rows.

```dx
(import cell)
(import inspector)
(import std/text)

(test "jump to the last page and rewrap the open detail"
  (let/* [
    (source (new inspector/Source "List" "Empty" 1 "abcdef"))
    (render (new (inspector/Renderer text/T)
      (lambda [_ _ columns] (cell/line "A" columns))
      (lambda [data _ columns] (cell/wrap data columns (lambda [_] (variant _ Plain))))))
    (list (inspector/create source 2 5))
    (open (inspector/update render (variant _ Navigate (variant _ Toggle)) list))
    (first (inspector/detail-range open))
    (last (inspector/scroll-to open (get first total)))
    (bottom (inspector/detail-range last))
    (wide (inspector/detail-range (inspector/update render (variant _ Resize 3 5) last)))]
    (and (= (get first first) 0) (= (get first end) 2) (= (get first total) 3)
      (= (get bottom first) 1) (= (get bottom end) 3)
      (= (get wide first) 0) (= (get wide end) 2) (= (get wide total) 2))))
```

## Decode reads

[Input](input.dx) accepts arbitrary chunks of terminal bytes mapped one-to-one onto code units.
`input/feed` handles navigation keys, printable ASCII and SGR button and wheel reports.
Use `input/typed` when the application also accepts text.
It assembles UTF-8 across reads and reports each code point as `Char`.
It also recognizes Left, Right and Delete.
Include these variants when matching `input/Event` exhaustively.
Unbound ASCII controls such as Backspace and DEL also produce `Char`.
Handle those bindings before inserting text.
Malformed encodings and C1 controls produce no text.
Both decoders discard bracketed paste and skip terminal replies.
Keep the returned decoder between reads, use `input/resize` on resize and start fresh when focus changes.

```dx
(import input)

(test "a character can straddle two terminal reads"
  (let/* [
    (first (input/typed (input/start) "\u00c3"))
    (last (input/typed (get first next) "\u00a9\r"))]
    (match (get last events)
      ((:array (Char 233) (Enter)) true)
      (_ false))))
```

```dx
(import input)
(import std/array)

(test "decode a split SGR click"
  (let/* [
    (part (input/feed (input/start) "\u001b[<0;4;"))
    (rest (input/feed (get part next) "3M"))]
    (and (= (array/length (get part events)) 0)
      (match (get rest events)
        ((:array (Click 3 2)) true)
        (_ false)))))
```

On resize, call `input/resize` on the decoder and redraw before accepting a new pointer target.
Pass each event and the visible frame to `inspector/control`.
For `Navigate` apply the event to the model.
For `Close` release input and restore terminal modes.
For `Ignore` continue reading.
Discard the decoder when returning focus to another application.
Use bounded reads to limit the number of events in a batch.

## Edit a single line

[Entry](entry.dx) keeps the text, a cursor on a grapheme boundary and a limit in UTF-16 code units.
Use `entry/value` for the whole draft and `entry/offset` for the insertion offset in those units.
`entry/prompt` displays an underscore at the cursor with as many nearby cells as fit.
It escapes controls through [cell](cell.dx).
Pass the prompt through the same cell renderer as other labels.
The caller owns Enter, cancellation, focus and paste policy.

```dx
(import entry)
(import input)
(import std/array)
(import std/text)

(test "insert a missing letter before the end of a word"
  (let/* [
    (events (get (input/typed (input/start) "wst\u001b[D\u001b[De") events))
    (draft (array/fold events (entry/create 32) entry/update))]
    (and (text/= (entry/value draft) "west")
      (= (entry/offset draft) 2)
      (text/= (entry/prompt draft 5) "we_st")
      (text/= (entry/prompt draft 2) "_s"))))
```

| Key | Effect |
| --- | --- |
| Left or Ctrl-B, Right or Ctrl-F | Move by one grapheme. |
| Home or Ctrl-A, End or Ctrl-E | Move to the start or end. |
| Backspace, Delete | Remove the previous or next grapheme. |
| Ctrl-U | Clear the line. |

If an edit joins neighboring graphemes, the cursor moves to the end of the joined grapheme.
The limit applies to the whole draft.
An insertion that would exceed it leaves the draft unchanged.

## Choose a value while typing

Use [Chooser](chooser.dx) when each edit should filter or reorder the list.
The caller supplies a pure function from the query text to an array of matching values.
For ranked matches, build an index once with [Editing](../../../stable/ui/editing/choice.dx) and call `choice/find` inside that function.
The TUI package also works with a simple predicate.

```dx
(import chooser)
(import entry)
(import std/array)
(import std/text)

(struct Stop [(id i32/T) (name text/T)])

(fn find [(query text/T)] (array/T Stop)
  (array/filter (array/literal _ (new Stop 8 "East") (new Stop 3 "West"))
    (lambda [stop] (text/starts-with (get stop name) query))))

(test "filter the list and return the original stop"
  (let/* [
    (s (chooser/resize ((chooser/create Stop) 32) 4))
    (all (chooser/load s find))
    (west (chooser/update all (variant _ Char 87) find))
    (view (chooser/view west))]
    (and (text/= (entry/prompt (chooser/draft west) 10) "W_")
      (= (get view count) 1) (= (get view selected) 0)
      (match (chooser/current west) ((Some stop) (= (get stop id) 3)) (_ false)))))
```

Pass the number of drawable list rows to `resize`, excluding any heading, prompt and footer.
Each row of `view.items` corresponds to the absolute match index `view.first` plus its position in that slice.
Use this index as a frame target and pass hits from the current visible frame to `pick`.
Forward wheel events only over the list.
Picking and navigating only change focus.
The caller handles Enter and cancellation, including any checks on clipped labels.

While waiting for data, use a matcher that returns an empty array.
Call `load` when the data arrives or the matching rule changes.
It preserves the draft, reruns the query and starts at the first match.
Discard old frame targets after a change and compare models with `same` only within one source and matching rule.
For a search that keeps the original row numbers, use [Search](#search-without-changing-row-numbers).

## Search without changing row numbers

[Search](search.dx) is an optional model for a fixed set of rows.
Give it the current absolute selection and each event from `input/typed`.
Slash starts a query, Enter submits it, and `n` or `N` moves in either direction with wraparound.
A submission includes the current row. A repeat moves past it.
Ctrl-G cancels the draft or clears the results.
Inside the 64-unit draft, [single-line editing](#edit-a-single-line) applies and `q` is text.
Backspace on an empty draft cancels it.
Interrupt and EOF still pass to the caller.

```dx
(import search)
(import input)
(import std/array)
(import std/text)

(struct ListState [(find (search/Model text/T)) (selected i32/T)])

(fn stops [] (array/T text/T) :effects []
  (array/literal _ "North" "East" "South"))

(fn literal [(query text/T)] text/T :effects [] query)

(test "find and wrap between two of the original three rows"
  (let/* [
    (events (get (input/typed (input/start) "/th\rn") events))
    (start (new ListState ((search/initial text/T)) 0))
    (done (array/fold events start (lambda [s key]
      (match (search/update (get s find) key (get s selected) stops literal text/contains)
        ((Select next row) (new ListState next row))
        ((Set next) (with s {find next}))
        ((Pass) s)))))]
    (and (= (search/count (get done find)) 2)
      (= (get done selected) 2)
      (match (search/update (get done find) (variant _ Char 110) 2 stops literal text/contains)
        ((Select _ 0) true)
        (_ false)))))
```

For `Pass`, use the original event with `inspector/control`.
For `Set`, keep the returned search model.
For `Select`, also send `Navigate (Select row)` to the inspector.
Use `search/prompt` as a temporary title while editing.
After submission, `search/query`, `search/count` and `search/position` can supply a status line.
Position is zero-based and absent on an unmatched row.

The first nonempty submission loads the array in display order.
The parser runs once per submission and the predicate runs once per row.
Repeats use binary search on the matching row numbers.
The model stores data only. Clear it or use `search/initial` when the source or matching rule changes.
For case-folded multiword search, use [editing terms](../../../stable/ui/editing/terms.dx) as a separate dependency and pass `terms/parse` and `terms/matches` with an array of `terms/Row`.

## Width policy

Advance through a string with `cell/read`, starting at UTF-16 offset zero and passing the returned `end` to the next call.
The reader uses `std/grapheme` for cluster boundaries.
A terminal's cursor advance can differ between modes even for the same cluster.
For example, a flag occupies four columns in the default mode of libghostty-vt 1.1 and two when grapheme mode is enabled.
Reserve four to avoid crossing the right margin in either mode.
The same budget applies to an emoji with a skin tone.

Printable Latin through Extended-B takes one column.
Other printable scalars use a conservative two-column budget.
Common combining blocks and variation selectors stay attached to their base.
A keycap or emoji presentation selector can widen a one-column base to two.
A leading control, a space or an isolated mark is handled separately.
Control and formatting characters in the supported ranges become visible escapes, including joiners inside emoji sequences.
A clip omits a display unit that cannot fit.
Wrapping replaces an oversized unit with one question mark in a nonempty viewport.
The estimate can leave spare cells for combining scripts, emoji and ambiguous-width characters.

Row targets cover whole rows and require no assumptions about individual glyph positions.

From the collection root run `dx test --workspace . incubator/ui/tui` and `dx test --workspace . --markdown incubator/ui/tui`.
