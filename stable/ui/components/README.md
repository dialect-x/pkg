# Components

Use the interaction rules for a control without creating a view or opening a window.
The package depends only on the dX standard library.

[List box](listbox.dx) works out which rows to request from a large collection.
Partially visible rows count.
The end index is exclusive.
When a filter temporarily highlights a fallback, use `:reselect true` in `listbox/respond` to confirm that item on a click.
Pressing Up at the top still leaves the cursor alone.

```dx
(import listbox)

(test "a half-row scroll exposes a third row"
  (let rows (listbox/visible 10000 30 15 60)
    (and (= (get rows first) 0) (= (get rows end) 3))))
```

[Grid](grid.dx) combines independent row and column cursors with a rectangular window of text.
Give every row and column a stable key, even when labels repeat.
Call `grid/window` with the body size after reserving the headers.
The callbacks receive absolute indices.
Pass the same source and resulting view to `grid/respond`.
A pick must still match both indices and both keys.
Scrolling leaves the selection in place.
Use `:follow true` to reveal it again on a resize or keyboard move.
By default a window accepts up to 65,536 cells.
Use `:limit` to set a smaller or larger rendering budget.

The following window shows the last four cells of a generated table.
The selection uses zero-based coordinates and the labels start at one.

```dx
(import grid)
(import listbox)
(import std/array)
(import std/text)

(fn/private heading [(i i32/T)] listbox/Item :effects []
  (new listbox/Item {key i label (text/format (+ i 1))}))

(test "follow the last cell without allocating the table"
  (let/* [
    (source (new grid/Source 50000000 10000000 heading heading
      (lambda [r c] (text/format (+ r 1) "/" (+ c 1)))))
    (point (new grid/Cursor (new listbox/Cursor 49999999 0) (new listbox/Cursor 9999999 0)))]
    (match (grid/window source 40 100 200 80 point :follow true :limit 4)
      ((Some view)
        (let cells (get view cells)
          (and (= (array/length cells) 2)
            (text/= (array/get (array/get cells 1) 1) "50000000/10000000"))))
      (_ false))))
```

[Slider](slider.dx) and [scrub](scrub.dx) separate previews from committed values.
[Pane](pane.dx) chooses a split or a compact presentation when space is limited.
[Tabs](tabs.dx) keeps the active page by key during reordering.
[Command](command.dx) validates shortcut names.
[Controller](controller.dx) translates normalized controller samples into actions and handles repeats.

Run `dx test .` and `dx test --markdown .` in this directory.
